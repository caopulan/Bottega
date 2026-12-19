import {
  CommandId,
  isBotExecutionThread,
  type OrchestrationV2ThreadShell,
  ProjectId,
  type ThreadId,
  type ThreadWorkspaceDestination,
} from "@renaissancemind/contracts";
import { expandHomePath } from "@renaissancemind/provider-core/server/pathExpansion";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import { isWslSharePath } from "@renaissancemind/shared/path";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import {
  OrchestratorDispatchError,
  OrchestratorV2,
  threadHasUnfinishedWork,
} from "../orchestration-v2/Orchestrator.ts";
import { userFacingDispatchErrorMessage } from "../orchestration-v2/UserFacingErrors.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import { removeEmptyDirectory } from "../vcs/removeEmptyDirectory.ts";
import { withWorkspaceLease } from "../workspace/workspaceLease.ts";
import * as ManagedProjectFolders from "./ManagedProjectFolders.ts";
import * as ProjectService from "./ProjectService.ts";

export class ThreadWorkspaceError extends Schema.TaggedError<ThreadWorkspaceError>()(
  "ThreadWorkspaceError",
  {
    reason: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.reason;
  }
}

// Project refusals and the orchestrator's own string rejections are written for users;
// wrapped lower-level failures are not.
const isProjectInvalid = Schema.is(ProjectService.ProjectInvalidError);
const isDispatchError = Schema.is(OrchestratorDispatchError);
const workspaceFailure = (fallback: string) => (cause: unknown) =>
  new ThreadWorkspaceError({
    reason: isProjectInvalid(cause)
      ? cause.detail
      : isDispatchError(cause) && typeof cause.cause === "string"
        ? (userFacingDispatchErrorMessage(cause.cause) ?? fallback)
        : fallback,
    cause,
  });

export class ThreadWorkspaceService extends Context.Service<
  ThreadWorkspaceService,
  {
    readonly moveWorkspace: (input: {
      readonly threadId: ThreadId;
      readonly target: ThreadWorkspaceDestination;
    }) => Effect.Effect<
      { readonly projectId: ProjectId; readonly cwd: string },
      ThreadWorkspaceError
    >;
    /**
     * Turns a No project thread's folder into a project, in place, and moves the other
     * threads in that folder with it, except side chats. Running it again finishes a partial move.
     */
    readonly promote: (input: {
      readonly threadId: ThreadId;
    }) => Effect.Effect<{ readonly projectId: ProjectId }, ThreadWorkspaceError>;
  }
>()("bottega/project/ThreadWorkspaceService") {}

const make = Effect.gen(function* () {
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const orchestrator = yield* OrchestratorV2;
  const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
  const random = yield* SecureRandom.SecureRandom;
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const realPath = (folder: string) =>
    fileSystem.realPath(folder).pipe(Effect.orElseSucceed(() => folder));

  const fail = (reason: string) => (cause: unknown) => new ThreadWorkspaceError({ reason, cause });

  const promote: ThreadWorkspaceService["Service"]["promote"] = Effect.fn(
    "ThreadWorkspaceService.promote",
  )(function* (input) {
    const thread = yield* threads.getThreadShell(input.threadId).pipe(
      Effect.mapError(fail("Could not read the thread.")),
      Effect.filterOrFail(
        (shell) => shell !== null,
        () => new ThreadWorkspaceError({ reason: "Thread not found." }),
      ),
    );
    if (thread.lineage.sideChat) {
      return yield* new ThreadWorkspaceError({ reason: "Side chats cannot change projects." });
    }
    const project = yield* projects
      .getById(thread.projectId)
      .pipe(Effect.mapError(fail("Could not read the thread's project.")));
    const folder = thread.worktreePath ?? Option.getOrUndefined(project)?.workspaceRoot;
    const scratchRoot = Option.getOrUndefined(yield* managedFolders.scratchRoot);
    const isScratch = yield* managedFolders.isScratchProject(thread.projectId);
    // A thread already rooted at its folder is a partial earlier promotion; finish it.
    const alreadyPromoted =
      Option.isSome(project) && project.value.workspaceRoot === folder && !isScratch;
    if (
      folder === undefined ||
      scratchRoot === undefined ||
      (yield* realPath(path.dirname(folder))) !== (yield* realPath(scratchRoot)) ||
      !(isScratch || alreadyPromoted)
    ) {
      return yield* new ThreadWorkspaceError({
        reason: "Only a No project thread with its own folder can become a project.",
      });
    }

    const snapshot = yield* Effect.flatten(
      threads.readShellSnapshot({ worktreePath: folder }),
    ).pipe(Effect.mapError(fail("Could not read the threads in this folder.")));
    const moveSet = new Map<ThreadId, OrchestrationV2ThreadShell>();
    if (isScratch) moveSet.set(thread.id, thread);
    for (const candidate of [...snapshot.threads, ...snapshot.archivedThreads]) {
      if (candidate.lineage.sideChat) continue;
      if (yield* managedFolders.isScratchProject(candidate.projectId)) {
        moveSet.set(candidate.id, candidate);
      }
    }

    for (const candidate of moveSet.values()) {
      if (
        isBotExecutionThread(candidate.id) ||
        (candidate.handoff !== undefined && candidate.handoff.state !== "failed")
      ) {
        return yield* new ThreadWorkspaceError({
          reason: `"${candidate.title}" cannot change workspace.`,
        });
      }
      const records = yield* threads
        .getThreadRecords(candidate.id, ["runs", "runtimeRequests"], { turnItemTypes: [] })
        .pipe(Effect.mapError(fail(`Could not read "${candidate.title}".`)));
      if (threadHasUnfinishedWork(records)) {
        return yield* new ThreadWorkspaceError({
          reason: `"${candidate.title}" is still working. Finish or stop it first.`,
        });
      }
    }

    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        const projectId = yield* createProject(thread.title, folder);
        for (const candidate of moveSet.values()) {
          const commandId = CommandId.make(`scratch-promotion:${yield* randomId}`);
          yield* threads
            .dispatch({
              type: "thread.project.adopt-folder",
              commandId,
              threadId: candidate.id,
              projectId,
            })
            .pipe(
              Effect.mapError(fail(`Could not move "${candidate.title}". Try again.`)),
              Effect.andThen(scheduledTasks.notifyThreadWorkspaceChanged),
            );
        }
        return { projectId };
      }),
    );
  });

  const randomId = random.uuidV4();

  // bootstrap returns the project that already owns the folder, so retries reuse it.
  const createProject = Effect.fn("ThreadWorkspaceService.createProject")(function* (
    title: string,
    workspaceRoot: string,
  ) {
    const id = yield* randomId;
    return yield* projects
      .bootstrap({
        commandId: CommandId.make(`scratch-promotion-project:${id}`),
        projectId: ProjectId.make(id),
        title,
        workspaceRoot,
      })
      .pipe(
        Effect.map(({ project }) => project.id),
        // bootstrap reads before locking; racing creates return the winner in a conflict.
        Effect.catchTags({
          ProjectConflictError: (conflict) => Effect.succeed(conflict.conflictingProjectId),
        }),
        Effect.mapError(fail("Could not create the project.")),
      );
  });

  const moves = yield* KeyedLock.make<ThreadId>();
  const moveWorkspace: ThreadWorkspaceService["Service"]["moveWorkspace"] = Effect.fn(
    "ThreadWorkspaceService.moveWorkspace",
  )(
    function* ({ threadId, target }) {
      const thread = yield* threads
        .getThreadShell(threadId)
        .pipe(Effect.mapError(fail("Could not read the thread.")));
      if (thread === null || thread.deletedAt !== null || thread.archivedAt !== null) {
        return yield* new ThreadWorkspaceError({ reason: "Thread is unavailable." });
      }
      if (
        isBotExecutionThread(thread.id) ||
        thread.lineage.relationshipToParent === "subagent" ||
        thread.handoff?.state === "pending" ||
        thread.handoff?.state === "departing" ||
        thread.handoff?.state === "departed"
      ) {
        return yield* new ThreadWorkspaceError({
          reason: "This thread cannot change workspace.",
        });
      }
      if (thread.lineage.sideChat && (target.type === "project" || target.type === "scratch")) {
        return yield* new ThreadWorkspaceError({ reason: "Side chats cannot change projects." });
      }
      const records = yield* threads
        .getThreadRecords(threadId, ["runs", "runtimeRequests"], {
          turnItemTypes: [],
        })
        .pipe(Effect.mapError(fail("Could not read the thread's activity.")));
      if (threadHasUnfinishedWork(records)) {
        return yield* new ThreadWorkspaceError({
          reason: "Finish or stop the thread's current work before moving it.",
        });
      }
      const projectId =
        target.type === "scratch"
          ? (yield* managedFolders.ensureScratchProject.pipe(
              Effect.mapError(
                (cause) => new ThreadWorkspaceError({ reason: cause.message, cause }),
              ),
            )).projectId
          : target.type === "project"
            ? target.projectId
            : thread.projectId;
      const project = Option.getOrUndefined(
        yield* projects
          .getById(projectId)
          .pipe(Effect.mapError(fail("Could not read the project."))),
      );
      if (project === undefined || project.archivedAt != null) {
        return yield* new ThreadWorkspaceError({
          reason: "The destination project is unavailable.",
        });
      }
      const isScratch = yield* managedFolders.isScratchProject(projectId);
      const directoryTarget =
        target.type === "directory" || target.type === "project-directory"
          ? {
              type: target.type,
              path: expandHomePath(target.path, yield* HostProcess.HomeDirectory),
            }
          : null;
      if (directoryTarget !== null && !path.isAbsolute(directoryTarget.path)) {
        return yield* new ThreadWorkspaceError({
          reason: "Enter an absolute path on the thread's machine.",
        });
      }
      if (
        directoryTarget !== null &&
        isWslSharePath(directoryTarget.path) &&
        (yield* HostProcess.isWindows)
      ) {
        return yield* new ThreadWorkspaceError({
          reason: "Choose this directory on its WSL backend.",
        });
      }
      if (directoryTarget?.type === "project-directory") {
        if (isScratch || thread.worktreePath !== null) {
          return yield* new ThreadWorkspaceError({
            reason: "This thread does not use the project directory.",
          });
        }
        const commandId = CommandId.make(`repair-project-directory:${yield* randomId}`);
        const repaired = yield* orchestrator
          .withProjectWorkspaceRepair({
            commandId,
            threadId,
            projectId,
            commit: (plan) =>
              projects.update({
                commandId,
                projectId,
                workspaceRoot: directoryTarget.path,
                workspaceRepair: { ...plan, expectedMissingRoot: project.workspaceRoot },
              }),
          })
          .pipe(Effect.mapError(workspaceFailure("Could not change the project folder.")));
        return { projectId, cwd: repaired.workspaceRoot };
      }
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          let allocatedScratch: string | undefined;
          const commandId = CommandId.make(`thread-workspace-move:${yield* randomId}`);
          const worktreePath = yield* Effect.gen(function* () {
            if (directoryTarget?.type === "directory") {
              return yield* fileSystem
                .realPath(directoryTarget.path)
                .pipe(
                  Effect.mapError(
                    fail(`The destination directory is unavailable: ${directoryTarget.path}`),
                  ),
                );
            }
            if (!isScratch) return null;
            if (thread.projectId === projectId && thread.worktreePath !== null) {
              const worktreePath = thread.worktreePath;
              const exists = yield* fileSystem.stat(worktreePath).pipe(
                Effect.map((stat) => stat.type === "Directory"),
                Effect.catch((error) =>
                  error.reason._tag === "NotFound"
                    ? Effect.succeed(false)
                    : Effect.fail(
                        new ThreadWorkspaceError({
                          reason: `Could not check the thread's folder: ${worktreePath}`,
                          cause: error,
                        }),
                      ),
                ),
              );
              if (exists) return worktreePath;
            }
            return yield* managedFolders
              .folderForThread({ threadId, projectId, text: thread.title })
              .pipe(
                Effect.map(Option.getOrNull),
                Effect.filterOrFail(
                  (folder) => folder !== null,
                  () =>
                    new ThreadWorkspaceError({ reason: "Could not create a No project folder." }),
                ),
                Effect.mapError(fail("Could not create a No project folder.")),
                Effect.tap((folder) =>
                  Effect.sync(() => {
                    allocatedScratch = folder;
                  }),
                ),
              );
          });
          const commit = threads
            .dispatch({
              type: "thread.workspace.move",
              commandId,
              threadId,
              projectId,
              worktreePath,
              expectedProjectId: thread.projectId,
              expectedWorktreePath: thread.worktreePath,
            })
            .pipe(
              Effect.mapError(workspaceFailure("Could not change the thread's workspace.")),
              Effect.onError(() =>
                Effect.gen(function* () {
                  if (allocatedScratch === undefined) return;
                  const owners = yield* threads.getShellSnapshot({
                    worktreePath: allocatedScratch,
                  });
                  if (owners.threads.length === 0 && owners.archivedThreads.length === 0)
                    yield* removeEmptyDirectory(allocatedScratch);
                }).pipe(Effect.ignoreCause({ log: true })),
              ),
              Effect.andThen(scheduledTasks.notifyThreadWorkspaceChanged),
            );
          yield* worktreePath === null
            ? commit
            : withWorkspaceLease(path.resolve(worktreePath), commit);
          return { projectId, cwd: worktreePath ?? project.workspaceRoot };
        }),
      );
    },
    (effect, input) => moves.withLock(input.threadId, effect),
  );

  return ThreadWorkspaceService.of({ promote, moveWorkspace });
});

export const layer = Layer.effect(ThreadWorkspaceService, make);
