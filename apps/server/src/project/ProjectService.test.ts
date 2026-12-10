import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Queue from "effect/Queue";
import * as Tracer from "effect/Tracer";
import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthSessionId,
  EventId,
  ThreadId,
  OrchestrationV2AppThread,
  CommandId,
  ExternalSyncGroupId,
  ClientVisibleServerSettings,
  DEFAULT_EXTERNAL_SYNC_RULES,
  type Project,
  ProjectId,
  type ProjectTrackedFolder,
  ProviderInstanceId,
} from "@renaissancemind/contracts";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import { TestClock } from "effect/testing";
import * as Schema from "effect/Schema";
import { updateSettingsWithProjectSync } from "./externalSyncSettings.ts";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import {
  orchestrationCommandDuration,
  orchestrationCommandsTotal,
} from "../observability/Metrics.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as IdAllocator from "@renaissancemind/provider-core/server/IdAllocator";
import * as LegacyV1ThreadImporter from "../orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as RuntimeLayer from "../orchestration-v2/runtimeLayer.ts";
import * as ThreadCommandExecutor from "../orchestration-v2/ThreadCommandExecutor.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as ProjectEnrichmentService from "./ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "./ProjectFaviconResolver.ts";
import { projectMutationOperation } from "./ProjectMutation.ts";
import * as ProjectService from "./ProjectService.ts";
import * as ExternalLauncher from "../process/externalLauncher.ts";
import { makeSyncedFiles } from "../workspace/syncedFiles.ts";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Stream from "effect/Stream";
import * as RepositoryIdentityResolver from "./RepositoryIdentityResolver.ts";
import * as T3ProjectFileLoader from "./T3ProjectFileLoader.ts";

const decodeSyncThread = Schema.decodeUnknownEffect(OrchestrationV2AppThread);
const encodePublicSettings = Schema.encodeEffect(ClientVisibleServerSettings);
const decodePublicSettings = Schema.decodeEffect(ClientVisibleServerSettings);

const layerWorkspacePaths = Layer.succeed(WorkspacePaths.WorkspacePaths, {
  normalizeWorkspaceRoot: (workspaceRoot) => Effect.succeed(workspaceRoot.replace(/\/$/, "")),
  resolveRelativePathWithinRoot: ({ workspaceRoot, relativePath }) =>
    Effect.succeed({ absolutePath: `${workspaceRoot}/${relativePath}`, relativePath }),
});

const layerMetadata = Layer.merge(
  Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
    resolve: (workspaceRoot) =>
      Effect.succeed({
        canonicalKey: `github.com/t3tools/${workspaceRoot.split("/").at(-1)}`,
        locator: {
          source: "git-remote" as const,
          remoteName: "origin",
          remoteUrl: `git@github.com:t3tools/${workspaceRoot.split("/").at(-1)}.git`,
        },
        rootPath: workspaceRoot,
      }),
  }),
  Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
    invalidate: () => Effect.void,
    resolvePath: (workspaceRoot) => Effect.succeed(`${workspaceRoot}/favicon.svg`),
  }),
);

class EnrichmentCompletions extends Context.Service<EnrichmentCompletions, Queue.Queue<void>>()(
  "bottega/project/ProjectService.test/EnrichmentCompletions",
) {}

const layerEnrichmentCompletions = Layer.effectContext(
  Effect.gen(function* () {
    const completions = yield* Queue.unbounded<void>();
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        const end = span.end.bind(span);
        span.end = (...args) => {
          end(...args);
          if (
            span.name === "ProjectEnrichmentService.resolveRepositoryIdentity" ||
            span.name === "ProjectEnrichmentService.resolveFavicon"
          ) {
            Queue.offerUnsafe(completions, undefined);
          }
        };
        return span;
      },
    });
    return Context.make(EnrichmentCompletions, completions).pipe(
      Context.add(Tracer.Tracer, tracer),
    );
  }),
);

const layerTestFor = (
  projectMetadataLayer: Layer.Layer<
    | ProjectFaviconResolver.ProjectFaviconResolver
    | RepositoryIdentityResolver.RepositoryIdentityResolver
  >,
) =>
  RuntimeLayer.layerProjectService.pipe(
    Layer.provideMerge(ProjectEnrichmentService.layer),
    Layer.provideMerge(layerWorkspacePaths),
    Layer.provideMerge(projectMetadataLayer),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(ServerSettings.layerTest()),
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "project-service-test-" })),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
    Layer.provideMerge(layerEnrichmentCompletions),
  );

const layerTest = layerTestFor(layerMetadata);

it.effect("resolves only the requested active project page in creation order", () =>
  Effect.gen(function* () {
    const inspected = yield* Ref.make<ReadonlySet<string>>(new Set());
    const note = (workspaceRoot: string) =>
      Ref.update(inspected, (roots) => new Set([...roots, workspaceRoot]));
    const metadata = Layer.merge(
      Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
        resolve: (workspaceRoot) =>
          note(workspaceRoot).pipe(
            Effect.as({
              canonicalKey: `example.test${workspaceRoot}`,
              locator: {
                source: "git-remote" as const,
                remoteName: "origin",
                remoteUrl: `https://example.test${workspaceRoot}.git`,
              },
              rootPath: workspaceRoot,
            }),
          ),
      }),
      Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
        invalidate: () => Effect.void,
        resolvePath: (workspaceRoot) => note(workspaceRoot).pipe(Effect.as(null)),
      }),
    );
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const service = yield* ProjectService.ProjectService;
      const enrichment = yield* ProjectEnrichmentService.ProjectEnrichmentService;
      const changes = yield* enrichment.subscribeChanges;
      const rows = Arr.makeBy(6, (index) => ({
        project_id: `page:${index}`,
        title: `Project ${index}`,
        workspace_root: `/work/page-${index}`,
        scripts_json: "[]",
        created_at: "2026-10-01T00:00:00.000Z",
        updated_at: "2026-10-01T00:00:00.000Z",
        deleted_at: index === 1 ? "2026-10-02T00:00:00.000Z" : null,
        auto_pull: 0,
      }));
      yield* sql`INSERT INTO projection_projects ${sql.insert(rows)}`;
      const first = yield* service.listPage({ cursor: 0, limit: 2 });
      assert.deepEqual(
        first.projects.map((project) => project.id),
        ["page:0", "page:2"],
      );
      assert.equal(first.nextCursor, 2);
      assert.deepEqual(
        first.projects.map((project) => project.repositoryIdentity?.canonicalKey),
        ["example.test/work/page-0", "example.test/work/page-2"],
      );
      // A sentinel queued after the page lets the enrichment workers finish
      // earlier requests before checking which workspaces were inspected.
      yield* enrichment.request("/work/page-sentinel");
      for (;;) {
        if ((yield* PubSub.take(changes)).workspaceRoot === "/work/page-sentinel") break;
      }
      assert.deepEqual(
        new Set(yield* Ref.get(inspected)),
        new Set(["/work/page-0", "/work/page-2", "/work/page-sentinel"]),
      );
      const second = yield* service.listPage({ cursor: first.nextCursor!, limit: 2 });
      assert.deepEqual(
        second.projects.map((project) => project.id),
        ["page:3", "page:4"],
      );
      assert.equal(second.nextCursor, 4);
      const last = yield* service.listPage({ cursor: second.nextCursor!, limit: 2 });
      assert.deepEqual(
        last.projects.map((project) => project.id),
        ["page:5"],
      );
      assert.isNull(last.nextCursor);
      assert.isFalse((yield* Ref.get(inspected)).has("/work/page-1"));
      assert.deepEqual(yield* service.listPage({ cursor: 99, limit: 2 }), {
        projects: [],
        nextCursor: null,
      });
    }).pipe(Effect.scoped, Effect.provide(layerTestFor(metadata)));
  }),
);

const layerProjectServiceDependencies = Layer.mergeAll(
  RuntimeLayer.layerEventSink,
  ProjectStore.layer,
  ProjectionStore.layer,
  IdAllocator.layer,
  ThreadCommandExecutor.layer,
).pipe(
  Layer.provideMerge(LegacyV1ThreadImporter.layer.pipe(Layer.provide(RuntimeLayer.layerEventSink))),
  Layer.provideMerge(ProjectEnrichmentService.layer),
  Layer.provideMerge(layerWorkspacePaths),
  Layer.provideMerge(layerMetadata),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerSettings.layerTest()),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "project-service-race-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const waitForProject = Effect.fn("ProjectServiceTest.waitForProject")(function* (
  service: ProjectService.ProjectService["Service"],
  projectId: ProjectId,
  predicate: (project: Project) => boolean,
) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const completions = yield* EnrichmentCompletions;
      for (;;) {
        const project = Option.getOrThrow(yield* service.getById(projectId));
        if (predicate(project)) return project;
        yield* Queue.take(completions);
      }
    }),
  );
});

it.effect(
  "binds file receipts and streamed copies to their session, revision, digest and launch action",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cwd = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "sync-open-" }));
      const projectId = ProjectId.make("verified-open");
      const service = yield* ProjectService.ProjectService;
      const group = ExternalSyncGroupId.make("aa996899-f6cd-4caf-908b-a26846f61aa6");
      yield* service.create({
        projectId,
        workspaceRoot: cwd,
        title: "Synced",
        commandId: CommandId.make("create-verified"),
      });
      const bound = yield* projectMutationOperation(service, {
        type: "project.update",
        projectId,
        commandId: CommandId.make("bind-verified"),
        externalSyncChange: { expectedRevision: 0, policy: { kind: "bound", id: group } },
      });
      const files = yield* makeSyncedFiles(path.join(cwd, "internal"), () => Effect.succeed(false));
      const session = AuthSessionId.make("fingerprint-session"),
        other = AuthSessionId.make("other-session");
      const bytes = new TextEncoder().encode("document");
      const target = path.join(cwd, "document.txt");
      yield* fs.writeFile(target, bytes);
      const request = {
        target: { kind: "member", projectId, segments: ["document.txt"] },
        expectedSyncId: group,
        expectedSyncRevision: bound.syncRevision!,
        read: { kind: "sha256", maxBytes: 1000 },
      } as const;
      const sink = yield* EventSink.EventSinkV2;
      const threadId = ThreadId.make("test-sync-thread");
      const nested = path.join(cwd, "nested");
      yield* fs.makeDirectory(nested);
      yield* fs.writeFileString(path.join(nested, "notes.txt"), "nested");
      const now = yield* DateTime.now;
      const thread = yield* decodeSyncThread({
        id: threadId,
        projectId,
        title: "External sync",
        providerInstanceId: "codex",
        modelSelection: { instanceId: "codex", model: "example" },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: nested,
        activeProviderThreadId: null,
        lineage: { rootThreadId: threadId, parentThreadId: null, relationshipToParent: null },
        forkedFrom: null,
        createdBy: "user",
        creationSource: "web",
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        settledOverride: null,
        settledAt: null,
        lastVisitedAt: null,
        deletedAt: null,
      });
      yield* sink.write({
        events: [
          {
            id: EventId.make("sync-thread-created"),
            type: "thread.created",
            threadId,
            occurredAt: now,
            payload: thread,
          },
        ],
      });
      const source = (from: ThreadId) =>
        files.fingerprint(session, {
          ...request,
          read: { kind: "stat" },
          target: {
            kind: "source",
            projectId,
            context: { kind: "thread", threadId: from },
            path: "notes.txt",
          },
        });
      const sourceStat = yield* source(threadId);
      assert.strictEqual(sourceStat.kind, "stat");
      if (sourceStat.kind === "stat")
        assert.deepStrictEqual(sourceStat.segments, ["nested", "notes.txt"]);
      assert.deepStrictEqual(yield* source(ThreadId.make("missing-thread")), {
        kind: "unmapped",
        reason: "sync_mismatch",
      });
      const hashes = yield* Effect.all(
        [files.fingerprint(session, request), files.fingerprint(session, request)],
        { concurrency: "unbounded" },
      );
      const hash = hashes[0];
      if (hash.kind !== "sha256") return yield* Effect.die(hash.kind);
      assert.deepStrictEqual(hashes[1], hash);
      const open = {
        actionId: "open",
        receipt: hash.receipt,
        expectedDigest: hash.digest,
        editor: "vscodium",
        intent: "aligned",
      } as const;
      assert.strictEqual((yield* files.openSyncedFile(other, open)).status, "reverify_required");
      assert.strictEqual(
        (yield* files.openSyncedFile(session, { ...open, expectedDigest: "0".repeat(64) })).status,
        "reverify_required",
      );
      yield* fs.writeFileString(target, "modified");
      assert.strictEqual((yield* files.openSyncedFile(session, open)).status, "reverify_required");
      yield* fs.writeFile(target, bytes);
      const renewed = yield* files.fingerprint(session, request);
      if (renewed.kind !== "sha256") return yield* Effect.die(renewed.kind);
      assert.notStrictEqual(hash.receipt, renewed.receipt);
      const verifiedOpen = { ...open, receipt: renewed.receipt };
      const bin = path.join(cwd, "bin");
      const env = { ...(yield* HostProcess.Environment), PATH: bin };
      const inHeadlessEditor = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(
          Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          Effect.provideService(HostProcess.Environment, env),
        );
      if ((yield* HostProcess.Platform) !== "win32") {
        yield* fs.makeDirectory(bin);
        // Exercise the real OS launcher with a headless executable at the editor's command name.
        yield* fs.symlink("/usr/bin/true", path.join(bin, "codium"));
        const opened = yield* inHeadlessEditor(
          Effect.all(
            [
              files.openSyncedFile(session, verifiedOpen),
              files.openSyncedFile(session, verifiedOpen),
            ],
            { concurrency: "unbounded" },
          ),
        );
        assert.deepStrictEqual(opened, [
          { status: "opened", resolvedPath: target },
          { status: "opened", resolvedPath: target },
        ]);
        assert.strictEqual(
          (yield* files.openSyncedFile(session, { ...verifiedOpen, actionId: "reused-receipt" }))
            .status,
          "reverify_required",
        );
      }
      yield* fs.writeFileString(path.join(cwd, "example.exe"), "executable");
      const execHash = yield* files.fingerprint(session, {
        ...request,
        target: { ...request.target, segments: ["example.exe"] },
      });
      if (execHash.kind !== "sha256") return yield* Effect.die(execHash.kind);
      assert.strictEqual(
        (yield* files.openSyncedFile(session, {
          ...open,
          actionId: "unsafe",
          receipt: execHash.receipt,
          expectedDigest: execHash.digest,
        })).status,
        "unsafe_executable",
      );
      const expiring = yield* files.fingerprint(session, request);
      if (expiring.kind !== "sha256") return yield* Effect.die(expiring.kind);
      yield* TestClock.adjust("3 minutes");
      assert.strictEqual(
        (yield* files.openSyncedFile(session, {
          ...open,
          receipt: expiring.receipt,
          actionId: "expired",
        })).status,
        "reverify_required",
      );
      yield* service.update({
        projectId,
        commandId: CommandId.make("disable-verified"),
        externalSyncChange: { expectedRevision: bound.syncRevision!, policy: { kind: "disabled" } },
      });
      assert.strictEqual(
        (yield* files.openSyncedFile(session, {
          ...open,
          actionId: "after-unlink",
          receipt: execHash.receipt,
          expectedDigest: execHash.digest,
        })).status,
        "reverify_required",
      );
      assert.deepStrictEqual(yield* files.fingerprint(session, request), {
        kind: "unmapped",
        reason: "sync_mismatch",
      });
      const prepare = () =>
        files.prepareTemporaryCopy(session, {
          fileName: "report.txt",
          sizeBytes: bytes.length,
          expectedSha256: hash.digest,
        });
      const copy = yield* prepare();
      const copyOpen = { ...copy, actionId: "temp", editor: "vscodium" } as const;
      assert.strictEqual(
        (yield* files.openTemporaryCopy(session, copyOpen)).status,
        "reverify_required",
      );
      assert.isTrue(
        (yield* Effect.result(
          files.uploadTemporaryCopy(other, copy.copyId, 0, true, Stream.make(bytes)),
        ))._tag === "Failure",
      );
      yield* files.uploadTemporaryCopy(
        session,
        copy.copyId,
        0,
        false,
        Stream.make(bytes.subarray(0, 2)),
      );
      assert.isTrue(
        (yield* Effect.result(
          files.uploadTemporaryCopy(session, copy.copyId, 0, true, Stream.make(bytes)),
        ))._tag === "Failure",
      );
      yield* files.uploadTemporaryCopy(
        session,
        copy.copyId,
        2,
        true,
        Stream.make(bytes.subarray(2)),
      );
      assert.strictEqual(
        (yield* files.openTemporaryCopy(other, copyOpen)).status,
        "reverify_required",
      );
      if ((yield* HostProcess.Platform) !== "win32") {
        const opened = yield* inHeadlessEditor(files.openTemporaryCopy(session, copyOpen));
        if (opened.status !== "opened") return yield* Effect.die(opened.status);
        assert.strictEqual(path.extname(opened.resolvedPath), ".txt");
        assert.strictEqual(yield* fs.readFileString(opened.resolvedPath), "document");
        assert.strictEqual(
          (yield* fs.stat(path.dirname(opened.resolvedPath))).mode! & 0o777,
          0o700,
        );
      }
      for (const wrong of [
        bytes.subarray(0, 2),
        new Uint8Array(bytes.length),
        new Uint8Array(bytes.length + 1),
      ]) {
        const invalid = yield* prepare();
        assert.isTrue(
          (yield* Effect.result(
            files.uploadTemporaryCopy(session, invalid.copyId, 0, true, Stream.make(wrong)),
          ))._tag === "Failure",
        );
        assert.strictEqual(
          (yield* files.openTemporaryCopy(session, {
            ...copyOpen,
            ...invalid,
            actionId: invalid.copyId,
          })).status,
          "reverify_required",
        );
        assert.isTrue(
          (yield* Effect.result(
            files.uploadTemporaryCopy(session, invalid.copyId, 0, true, Stream.make(bytes)),
          ))._tag === "Failure",
        );
      }
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.merge(ProjectService.layer, ExternalLauncher.layer).pipe(
          Layer.provideMerge(layerProjectServiceDependencies),
        ),
      ),
    ),
);

it.layer(layerTest)("ProjectService", (it) => {
  it.effect(
    "resolves root, marker and binding identity under revision locks and emits explicit unlink",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "project-sync-" }),
        );
        const sub = path.join(root, "Q4", "Finance");
        yield* fs.makeDirectory(sub, { recursive: true });
        const service = yield* ProjectService.ProjectService;
        const settings = yield* ServerSettings.ServerSettingsService;
        const projectId = ProjectId.make("external-sync-service");
        const outerId = ExternalSyncGroupId.make("11111111-1111-4111-8111-111111111111");
        const ruleId = ExternalSyncGroupId.make("22222222-2222-4222-8222-222222222222");
        const markerId = ExternalSyncGroupId.make("33333333-3333-4333-8333-333333333333");
        const policy = (
          expectedRevision: number,
          kind: "inherit" | "disabled" | "bound",
          cmd: string,
        ) =>
          service.update({
            projectId,
            commandId: CommandId.make(cmd),
            externalSyncChange: {
              expectedRevision,
              policy: kind === "bound" ? { kind, id: outerId } : { kind },
            },
          });
        const created = yield* service.create({
          projectId,
          commandId: CommandId.make("create-sync"),
          workspaceRoot: sub,
          title: "Finance",
        });
        assert.strictEqual(created.syncIdentity, null);
        yield* fs.writeFileString(path.join(sub, ".bottega-sync"), markerId + "\n");
        const saved = yield* updateSettingsWithProjectSync(settings, service, {
          externalSyncRulesMutation: {
            expectedRevision: 0,
            upserts: {
              [outerId]: { label: "Outer", rootPath: root },
              [ruleId]: { label: "Quarter", rootPath: path.join(root, "Q4") },
            },
          },
        });
        const encoded = yield* encodePublicSettings(saved);
        assert.isFalse(Object.hasOwn(encoded, "externalSyncRules"));
        assert.deepStrictEqual(
          (yield* decodePublicSettings(encoded)).externalSyncRules,
          DEFAULT_EXTERNAL_SYNC_RULES,
        );
        const shell = () => service.getShell(projectId).pipe(Effect.map(Option.getOrThrow));
        const matched = yield* shell();
        assert.deepStrictEqual(matched.syncIdentity, {
          source: "root_rule",
          id: "b47ca85a-5394-5973-aee6-5361b856ee46",
        });
        const enabled = yield* updateSettingsWithProjectSync(settings, service, {
          externalSyncRulesMutation: { expectedRevision: 1, markersEnabled: true },
        });
        assert.strictEqual(enabled.externalSyncRules.revision, 2);
        const portable = yield* shell();
        assert.deepStrictEqual(portable.syncIdentity, { source: "marker_file", id: markerId });
        const conflict = yield* service.syncMarker({
          projectId,
          expectedRevision: portable.syncRevision!,
          action: "create",
          id: outerId,
        });
        assert.strictEqual(conflict.status, "conflict");
        assert.strictEqual(
          yield* fs.readFileString(path.join(sub, ".bottega-sync")),
          markerId + "\n",
        );
        const bound = yield* policy(portable.syncRevision!, "bound", "bind-sync");
        assert.deepStrictEqual(bound.syncIdentity, { source: "project_binding", id: outerId });
        const attempts = yield* Effect.forEach(
          ["disable-1", "disable-2"],
          (id) => Effect.result(policy(bound.syncRevision!, "disabled", id)),
          { concurrency: "unbounded" },
        );
        assert.strictEqual(attempts.filter((attempt) => attempt._tag === "Success").length, 1);
        const disabled = yield* shell();
        assert.strictEqual(disabled.syncIdentity, null);
        assert.deepStrictEqual(disabled.syncPolicy, { kind: "disabled" });
        const restored = yield* policy(disabled.syncRevision!, "inherit", "restore-sync");
        assert.deepStrictEqual(restored.syncIdentity, portable.syncIdentity);
        const writes = yield* Effect.forEach(
          [true, false],
          (markersEnabled) =>
            Effect.result(
              updateSettingsWithProjectSync(settings, service, {
                externalSyncRulesMutation: { expectedRevision: 2, markersEnabled },
              }),
            ),
          { concurrency: "unbounded" },
        );
        assert.strictEqual(writes.filter((write) => write._tag === "Success").length, 1);
        const snapshot = yield* service.snapshot;
        assert.deepStrictEqual(
          snapshot.projects.find((p) => p.id === projectId)?.syncIdentity,
          (yield* shell()).syncIdentity,
        );
        yield* updateSettingsWithProjectSync(settings, service, {
          externalSyncRulesMutation: {
            expectedRevision: 3,
            markersEnabled: false,
            removeIds: [outerId, ruleId],
          },
        });
        yield* service.delete({
          projectId,
          commandId: CommandId.make("cleanup-sync"),
          force: true,
        });
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("creates, updates, resolves, snapshots, and soft-deletes projects", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const projectId = ProjectId.make("project:service-test");
      const modelSelection = {
        instanceId: ProviderInstanceId.make("codex_custom"),
        model: "gpt-5.1-codex",
      } as const;
      yield* TestClock.setTime(Date.parse("2026-06-20T10:00:00.000Z"));

      const created = yield* service.create({
        commandId: CommandId.make("command:project:create"),
        projectId,
        title: "Project",
        workspaceRoot: "/work/project/",
        defaultModelSelection: modelSelection,
        scripts: [
          {
            id: "setup",
            name: "Setup",
            command: "vp install",
            icon: "configure",
            runOnWorktreeCreate: true,
          },
        ],
      });
      assert.equal(created.workspaceRoot, "/work/project");
      assert.deepEqual(created.defaultModelSelection, modelSelection);
      assert.deepEqual(
        (yield* (yield* ServerSettings.ServerSettingsService).getSettings).projectSettingsOverrides[
          projectId
        ]?.defaultModelSelection,
        modelSelection,
      );
      assert.isNull(created.repositoryIdentity);
      assert.isNull(created.faviconPath);

      const hydratedCreated = yield* waitForProject(
        service,
        projectId,
        (project) => project.repositoryIdentity !== null && project.faviconPath !== null,
      );
      assert.equal(hydratedCreated?.repositoryIdentity?.canonicalKey, "github.com/t3tools/project");
      assert.equal(hydratedCreated?.faviconPath, "/work/project/favicon.svg");

      const updated = yield* service.update({
        commandId: CommandId.make("command:project:update"),
        projectId,
        title: "Renamed",
        autoPull: true,
        projectIcon: { kind: "emoji", emoji: "🦊" },
        faviconPath: "/work/project/custom.svg",
        defaultThreadEnvMode: "worktree",
      });
      assert.equal(updated.title, "Renamed");
      assert.equal(updated.createdAt, created.createdAt);
      assert.isTrue(updated.autoPull);
      assert.deepEqual(updated.projectIcon, { kind: "emoji", emoji: "🦊" });
      assert.equal(updated.faviconPath, "/work/project/custom.svg");
      assert.equal(updated.defaultThreadEnvMode, "worktree");

      const byId = yield* service.getById(projectId);
      const byWorkspace = yield* service.getByWorkspaceRoot("/work/project/");
      assert.isTrue(Option.isSome(byId));
      assert.isTrue(Option.isSome(byWorkspace));
      assert.equal(Option.getOrThrow(byWorkspace).id, projectId);
      assert.isTrue(Option.getOrThrow(byId).autoPull);
      assert.deepEqual(Option.getOrThrow(byId).projectIcon, updated.projectIcon);
      assert.equal(Option.getOrThrow(byId).faviconPath, updated.faviconPath);
      assert.equal(Option.getOrThrow(byId).defaultThreadEnvMode, "worktree");
      const reset = yield* service.update({
        commandId: CommandId.make("command:project:reset-appearance"),
        projectId,
        autoPull: false,
        projectIcon: null,
        faviconPath: null,
        defaultThreadEnvMode: null,
      });
      assert.isFalse(reset.autoPull);
      assert.isNull(reset.projectIcon);
      assert.equal(
        (yield* waitForProject(
          service,
          projectId,
          (project) => project.faviconPath === hydratedCreated.faviconPath,
        )).faviconPath,
        hydratedCreated.faviconPath,
      );
      assert.isNull(reset.defaultThreadEnvMode);
      assert.deepEqual(
        (yield* service.snapshot).projects.map((project) => project.id),
        [projectId],
      );

      const deleted = yield* service.delete({
        commandId: CommandId.make("command:project:delete"),
        projectId,
      });
      assert.isNotNull(deleted.deletedAt);
      assert.isTrue(Option.isNone(yield* service.getById(projectId)));
      assert.isTrue(Option.isSome(yield* service.getById(projectId, { includeDeleted: true })));
      assert.deepEqual((yield* service.snapshot).projects, []);

      const sql = yield* SqlClient.SqlClient;
      const changes = yield* sql<{ readonly event_type: string }>`
        SELECT event_type
        FROM orchestration_events
        WHERE aggregate_kind = 'project' AND stream_id = ${projectId}
        ORDER BY sequence ASC
      `;
      assert.deepEqual(
        changes.map((change) => change.event_type),
        ["project.created", "project.meta-updated", "project.meta-updated", "project.deleted"],
      );
    }),
  );

  it.effect("keeps a valid tracked folder list and refuses the others", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const projectId = ProjectId.make("project:tracked-folders");
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const work = yield* fileSystem.realPath(
        yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-tracked-" }),
      );
      yield* fileSystem.makeDirectory(`${work}/app/packages/web`, { recursive: true });
      yield* fileSystem.makeDirectory(`${work}/api`);
      yield* fileSystem.writeFileString(`${work}/notes.txt`, "not a folder\n");
      const folder = (folderPath: string) => ({ path: folderPath, name: "Folder" });
      const invalid = [
        ["relative", [folder("sibling")]],
        ["own-folder", [folder(`${work}/app/`)]],
        ["parent", [folder(work)]],
        ["duplicate", [folder(`${work}/api`), folder(`${work}/api/`)]],
        ["too-many", Array.from({ length: 129 }, (_, index) => folder(`/work/other/${index}`))],
        ["missing", [folder(`${work}/gone`)]],
        ["file", [folder(`${work}/notes.txt`)]],
      ] as const;
      const create = (key: string, trackedFolders: ReadonlyArray<ProjectTrackedFolder>) =>
        service.create({
          commandId: CommandId.make(`command:tracked:create:${key}`),
          projectId,
          title: "Tracked",
          workspaceRoot: `${work}/app`,
          trackedFolders,
        });
      const update = (key: string, change: Partial<ProjectService.ProjectUpdateInput>) =>
        service.update({
          commandId: CommandId.make(`command:tracked:update:${key}`),
          projectId,
          ...change,
        });

      for (const [key, trackedFolders] of invalid) {
        assert.equal(
          (yield* create(key, trackedFolders).pipe(Effect.flip))._tag,
          "ProjectInvalidError",
        );
      }
      const tracked = [folder(path.join(work, "api")), folder(path.join(work, "app/packages/web"))];
      const created = yield* create("valid", [folder(`${work}/api/`), tracked[1]!]);
      assert.deepEqual(created.trackedFolders, tracked);

      for (const [key, trackedFolders] of invalid) {
        assert.equal(
          (yield* update(key, { trackedFolders }).pipe(Effect.flip))._tag,
          "ProjectInvalidError",
        );
      }
      // The kept list is checked against the new folder, and stays as it was when refused.
      assert.equal(
        (yield* update("move-onto", { workspaceRoot: `${work}/api` }).pipe(Effect.flip))._tag,
        "ProjectInvalidError",
      );
      assert.deepEqual((yield* update("rename", { title: "Renamed" })).trackedFolders, tracked);
      assert.deepEqual(
        Option.getOrThrow(yield* service.getById(projectId)).trackedFolders,
        tracked,
      );
      // One folder out or in applies to the list the project has, not to one a client read.
      assert.deepEqual(
        (yield* update("untrack", { untrackFolders: [`${work}/api/`] })).trackedFolders,
        tracked.slice(1),
      );
      assert.deepEqual(
        (yield* update("track", { trackFolders: tracked })).trackedFolders,
        tracked.toReversed(),
      );
      yield* update("reorder", { trackedFolders: tracked });
      // A folder already tracked may go missing; only one being added has to be there.
      yield* fileSystem.remove(`${work}/api`, { recursive: true });
      assert.deepEqual(
        (yield* update("gone", { trackedFolders: tracked })).trackedFolders,
        tracked,
      );
      assert.deepEqual((yield* update("clear", { trackedFolders: [] })).trackedFolders, []);

      // A moved project lists the repositories of the folder it moved to, without being told.
      const moved = yield* fileSystem.realPath(
        yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-moved-" }),
      );
      yield* fileSystem.makeDirectory(`${moved}/web/.git`, { recursive: true });
      assert.deepEqual((yield* update("move", { workspaceRoot: moved })).trackedFolders, [
        { path: path.join(moved, "web"), name: "web", discovered: true },
      ]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("records the outcome and duration of a committed project command", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const successes = Metric.value(
        Metric.withAttributes(orchestrationCommandsTotal, {
          commandType: "project.create",
          outcome: "success",
        }),
      );
      const durations = Metric.value(
        Metric.withAttributes(orchestrationCommandDuration, { commandType: "project.create" }),
      );
      const successesBefore = (yield* successes).count;
      const durationsBefore = (yield* durations).count;

      yield* service.create({
        commandId: CommandId.make("command:metrics:create"),
        projectId: ProjectId.make("project:metrics"),
        title: "Metrics",
        workspaceRoot: "/work/metrics",
      });

      assert.strictEqual((yield* successes).count - successesBefore, 1);
      assert.strictEqual((yield* durations).count - durationsBefore, 1);
    }),
  );

  it.effect("auto-bootstraps a workspace exactly once", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      yield* TestClock.setTime(Date.parse("2026-06-20T10:00:00.000Z"));
      const input = {
        commandId: CommandId.make("command:bootstrap:first"),
        projectId: ProjectId.make("project:bootstrap"),
        title: "Bootstrap",
        workspaceRoot: "/work/bootstrap/",
      };
      const first = yield* service.bootstrap(input);
      const second = yield* service.bootstrap({
        ...input,
        commandId: CommandId.make("command:bootstrap:second"),
        projectId: ProjectId.make("project:bootstrap:unused"),
      });
      assert.isTrue(first.created);
      assert.isFalse(second.created);
      assert.equal(second.project.id, first.project.id);
    }),
  );

  it.effect("commits the event, the row and the receipt together, once per command id", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:retry");
      const input = {
        commandId: CommandId.make("command:retry:create"),
        projectId,
        title: "Retry",
        workspaceRoot: "/work/retry",
      };
      const first = yield* service.create(input);
      const retried = yield* service.create(input);
      assert.deepEqual(retried, first);
      const updateInput = {
        commandId: CommandId.make("command:retry:update"),
        projectId,
        autoPull: true,
      };
      yield* service.update(updateInput);
      yield* service.update(updateInput);

      const committed = yield* sql<{
        readonly sequence: number;
        readonly event_type: string;
        readonly receipt_sequence: number;
        readonly status: string;
        readonly aggregate_kind: string;
      }>`
        SELECT events.sequence, events.event_type,
          receipts.result_sequence AS receipt_sequence, receipts.status, receipts.aggregate_kind
        FROM orchestration_events AS events
        JOIN orchestration_command_receipts AS receipts ON receipts.command_id = events.command_id
        WHERE events.stream_id = ${projectId}
        ORDER BY events.sequence
      `;
      assert.deepEqual(
        committed.map((row) => [row.event_type, row.status, row.aggregate_kind]),
        [
          ["project.created", "accepted", "project"],
          ["project.meta-updated", "accepted", "project"],
        ],
      );
      for (const row of committed) assert.equal(row.receipt_sequence, row.sequence);
      assert.isTrue(Option.getOrThrow(yield* service.getById(projectId)).autoPull);
    }),
  );

  it.effect("replays a rejected receipt instead of re-planning the command", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:rejected");
      yield* service.create({
        commandId: CommandId.make("command:rejected:create"),
        projectId,
        title: "Rejected",
        workspaceRoot: "/work/rejected",
      });
      const invalid = {
        commandId: CommandId.make("command:rejected:script"),
        projectId,
        scripts: [
          {
            id: "Not.Valid",
            name: "Invalid",
            command: "true",
            icon: "play" as const,
            runOnWorktreeCreate: false,
          },
        ],
      };
      const first = yield* service.update(invalid).pipe(Effect.flip);
      assert.equal(first._tag, "ProjectInvalidError");
      assert.include(first.message, "Script IDs must be 1-24 lowercase letters");
      const replayed = yield* service
        .update({ ...invalid, scripts: [{ ...invalid.scripts[0]!, id: "valid" }] })
        .pipe(Effect.flip);
      assert.deepEqual(replayed, first);
      const receipts = yield* sql<{ readonly status: string; readonly aggregate_id: string }>`
        SELECT status, aggregate_id FROM orchestration_command_receipts
        WHERE command_id = ${invalid.commandId}
      `;
      assert.deepEqual(receipts, [{ status: "rejected", aggregate_id: projectId }]);
      const events = yield* sql`
        SELECT sequence FROM orchestration_events WHERE command_id = ${invalid.commandId}
      `;
      assert.deepEqual(events, []);
      assert.deepEqual(Option.getOrThrow(yield* service.getById(projectId)).scripts, []);
    }),
  );

  it.effect("saves a project's actions where Settings reads them", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const settings = yield* ServerSettings.ServerSettingsService;
      const projectId = ProjectId.make("project:actions");
      const script = {
        id: "likec4-start",
        name: "LikeC4 podgląd",
        command: "npx -y likec4@latest start",
        icon: "play" as const,
        runOnWorktreeCreate: false,
      };
      yield* service.create({
        commandId: CommandId.make("command:actions:create"),
        projectId,
        title: "Actions",
        workspaceRoot: "/work/actions",
        scripts: [script],
      });
      assert.deepEqual(
        (yield* settings.getSettings).projectSettingsOverrides[projectId]?.defaultProjectScripts,
        [script],
      );
      yield* settings.updateSettings({
        projectSettingsOverrides: {
          [projectId]: { defaultProjectScripts: [script], defaultThreadEnvMode: "worktree" },
        },
      });
      yield* service.update({
        commandId: CommandId.make("command:actions:update"),
        projectId,
        scripts: [],
      });
      assert.deepEqual((yield* settings.getSettings).projectSettingsOverrides[projectId], {
        defaultProjectScripts: [],
        defaultThreadEnvMode: "worktree",
      });
      // A retried command must not put its old actions back over a later edit.
      yield* settings.updateSettings({
        projectSettingsOverrides: { [projectId]: { defaultProjectScripts: [script] } },
      });
      yield* service.update({
        commandId: CommandId.make("command:actions:update"),
        projectId,
        scripts: [],
      });
      assert.deepEqual(
        (yield* settings.getSettings).projectSettingsOverrides[projectId]?.defaultProjectScripts,
        [script],
      );
    }),
  );

  it.effect("saves a project's default model in its Settings overrides", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const settings = yield* ServerSettings.ServerSettingsService;
      const projectId = ProjectId.make("project:default-model");
      const modelSelection = {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet-5-5",
        options: [{ id: "effort", value: "medium" }],
      };
      yield* settings.updateSettings({
        projectSettingsOverrides: { [projectId]: { defaultThreadEnvMode: "worktree" } },
      });
      yield* service.create({
        commandId: CommandId.make("command:default-model:create"),
        projectId,
        title: "Default model",
        workspaceRoot: "/work/default-model",
      });
      yield* service.update({
        commandId: CommandId.make("command:default-model:update"),
        projectId,
        defaultModelSelection: modelSelection,
      });
      assert.deepEqual((yield* settings.getSettings).projectSettingsOverrides[projectId], {
        defaultThreadEnvMode: "worktree",
        defaultModelSelection: modelSelection,
      });
    }),
  );

  it.effect("rejects a workspace another active project holds", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const other = ProjectId.make("project:conflict:mover");
      yield* service.create({
        commandId: CommandId.make("command:conflict:holder"),
        projectId: ProjectId.make("project:conflict:holder"),
        title: "Holder",
        workspaceRoot: "/work/conflict",
      });
      yield* service.create({
        commandId: CommandId.make("command:conflict:mover"),
        projectId: other,
        title: "Mover",
        workspaceRoot: "/work/conflict-mover",
      });
      const move = yield* service
        .update({
          commandId: CommandId.make("command:conflict:move"),
          projectId: other,
          workspaceRoot: "/work/conflict",
        })
        .pipe(Effect.flip);
      assert.equal(move._tag, "ProjectConflictError");
      assert.equal(
        Option.getOrThrow(yield* service.getById(other)).workspaceRoot,
        "/work/conflict-mover",
      );
    }),
  );

  it.effect("refuses a WSL share path on Windows and allows it elsewhere", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const onWindows = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(Effect.provideService(HostProcess.Platform, "win32"));
      const projectId = ProjectId.make("project:wsl-share");
      const refused = yield* onWindows(
        service.create({
          commandId: CommandId.make("command:wsl-share"),
          projectId,
          title: "WSL",
          workspaceRoot: "\\\\wsl$\\Ubuntu\\home\\ubuntu\\repo",
        }),
      ).pipe(Effect.flip);
      assert.equal(refused._tag, "ProjectInvalidError");
      assert.isTrue(Option.isNone(yield* service.getById(projectId)));

      const mover = ProjectId.make("project:wsl-share:mover");
      yield* onWindows(
        service.create({
          commandId: CommandId.make("command:wsl-share:mover"),
          projectId: mover,
          title: "Mover",
          workspaceRoot: "C:\\work\\wsl-share-mover",
        }),
      );
      const move = yield* onWindows(
        service.update({
          commandId: CommandId.make("command:wsl-share:move"),
          projectId: mover,
          workspaceRoot: "\\\\wsl.localhost\\Ubuntu\\home\\ubuntu\\repo",
        }),
      ).pipe(Effect.flip);
      assert.equal(move._tag, "ProjectInvalidError");

      const linux = yield* service
        .create({
          commandId: CommandId.make("command:wsl-share:linux"),
          projectId: ProjectId.make("project:wsl-share:linux"),
          title: "Linux",
          workspaceRoot: "\\\\wsl.localhost\\Ubuntu\\home\\ubuntu\\repo",
        })
        .pipe(Effect.provideService(HostProcess.Platform, "linux"));
      assert.equal(linux.title, "Linux");
    }),
  );

  it.effect("replays a workspace conflict after the workspace frees up", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const holderId = ProjectId.make("project:freed:holder");
      yield* service.create({
        commandId: CommandId.make("command:freed:holder"),
        projectId: holderId,
        title: "Holder",
        workspaceRoot: "/work/freed",
      });
      const claim = {
        commandId: CommandId.make("command:freed:claim"),
        projectId: ProjectId.make("project:freed:claim"),
        title: "Claim",
        workspaceRoot: "/work/freed",
      };
      const first = yield* service.create(claim).pipe(Effect.flip);
      yield* service.delete({
        commandId: CommandId.make("command:freed:delete"),
        projectId: holderId,
      });
      const replayed = yield* service.create(claim).pipe(Effect.flip);
      assert.deepEqual(replayed, first);
      assert.instanceOf(replayed, ProjectService.ProjectConflictError);
      assert.isTrue(
        Option.isNone(yield* service.getById(claim.projectId, { includeDeleted: true })),
      );
    }),
  );

  it.effect("returns the deleted project when a completed delete is retried", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:delete-retry");
      yield* service.create({
        commandId: CommandId.make("command:delete-retry:create"),
        projectId,
        title: "Delete retry",
        workspaceRoot: "/work/delete-retry",
      });
      // Enrichment landing between the two deletes would change the project the retry reads.
      yield* waitForProject(
        service,
        projectId,
        (project) => project.faviconPath !== null && project.repositoryIdentity !== null,
      );
      const input = { commandId: CommandId.make("command:delete-retry:delete"), projectId };
      const deleted = yield* service.delete(input);
      assert.deepEqual(yield* service.delete(input), deleted);
      const events = yield* sql<{ readonly command_id: string }>`
        SELECT command_id FROM orchestration_events
        WHERE stream_id = ${projectId} AND event_type = 'project.deleted'
      `;
      assert.deepEqual(events, [{ command_id: input.commandId }]);
    }),
  );

  it.effect("treats a deleted project as missing for updates and new deletes", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:deleted-target");
      yield* service.create({
        commandId: CommandId.make("command:deleted-target:create"),
        projectId,
        title: "Deleted target",
        workspaceRoot: "/work/deleted-target",
      });
      yield* service.delete({
        commandId: CommandId.make("command:deleted-target:delete"),
        projectId,
      });
      const again = yield* service
        .delete({ commandId: CommandId.make("command:deleted-target:delete-again"), projectId })
        .pipe(Effect.flip);
      assert.instanceOf(again, ProjectService.ProjectNotFoundError);
      const events = yield* sql<{ readonly event_type: string }>`
        SELECT event_type FROM orchestration_events
        WHERE stream_id = ${projectId} ORDER BY sequence ASC
      `;
      assert.deepEqual(
        events.map((event) => event.event_type),
        ["project.created", "project.deleted"],
      );
    }),
  );

  it.effect("rolls back the event and receipt when the row write fails", () =>
    Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:atomic");
      yield* sql`
        CREATE TRIGGER fail_project_row BEFORE INSERT ON projection_projects
        WHEN NEW.project_id = 'project:atomic'
        BEGIN SELECT RAISE(ABORT, 'injected row failure'); END
      `;
      const input = {
        commandId: CommandId.make("command:atomic:create"),
        projectId,
        title: "Atomic",
        workspaceRoot: "/work/atomic",
      };
      const failure = yield* service.create(input).pipe(Effect.flip);
      assert.equal(failure._tag, "ProjectOperationError");
      const leftovers = yield* sql<{ readonly count: number }>`
        SELECT
          (SELECT COUNT(*) FROM orchestration_events WHERE command_id = ${input.commandId}) +
          (SELECT COUNT(*) FROM orchestration_command_receipts WHERE command_id = ${input.commandId}) +
          (SELECT COUNT(*) FROM projection_projects WHERE project_id = ${projectId}) AS count
      `;
      assert.equal(leftovers[0]?.count, 0);
      yield* sql`DROP TRIGGER fail_project_row`;
      assert.equal((yield* service.create(input)).id, projectId);
    }),
  );
});

it.effect("keeps project snapshots available when optional metadata enrichment fails", () =>
  Effect.gen(function* () {
    const layerFailingMetadata = Layer.merge(
      Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
        resolve: () => Effect.succeed(null),
      }),
      Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
        invalidate: () => Effect.void,
        resolvePath: (workspaceRoot) =>
          Effect.fail(
            new ProjectFaviconResolver.ProjectFaviconResolutionError({
              operation: "stat-candidate",
              workspaceRoot,
              cause: "permission denied",
            }),
          ),
      }),
    );

    yield* Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const projectId = ProjectId.make("project:failed-enrichment");
      yield* service.create({
        commandId: CommandId.make("command:failed-enrichment:create"),
        projectId,
        title: "Still visible",
        workspaceRoot: "/work/failed-enrichment",
      });

      const snapshot = yield* service.snapshot;
      assert.equal(snapshot.projects.length, 1);
      assert.equal(snapshot.projects[0]?.id, projectId);
      assert.equal(snapshot.projects[0]?.title, "Still visible");
      assert.isNull(snapshot.projects[0]?.repositoryIdentity ?? null);
      assert.isNull(snapshot.projects[0]?.faviconPath ?? null);
    }).pipe(Effect.provide(layerTestFor(layerFailingMetadata)));
  }),
);

it.effect("invalidates workspace-derived metadata when a project moves", () =>
  Effect.gen(function* () {
    const metadataVersion = yield* Ref.make(1);
    const layerVersionedMetadata = Layer.merge(
      Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
        resolve: (workspaceRoot) =>
          Ref.get(metadataVersion).pipe(
            Effect.map((version) => ({
              canonicalKey: `example.test/v${version}${workspaceRoot}`,
              locator: {
                source: "git-remote" as const,
                remoteName: "origin",
                remoteUrl: `https://example.test/v${version}${workspaceRoot}.git`,
              },
              rootPath: workspaceRoot,
            })),
          ),
      }),
      Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
        invalidate: () => Effect.void,
        resolvePath: (workspaceRoot) =>
          Ref.get(metadataVersion).pipe(
            Effect.map((version) => `${workspaceRoot}/favicon-v${version}.svg`),
          ),
      }),
    );

    yield* Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const projectId = ProjectId.make("project:moved-enrichment");
      yield* service.create({
        commandId: CommandId.make("command:moved-enrichment:create"),
        projectId,
        title: "Moved",
        workspaceRoot: "/work/original",
      });
      assert.equal(
        (yield* waitForProject(
          service,
          projectId,
          (project) => project.faviconPath === "/work/original/favicon-v1.svg",
        )).faviconPath,
        "/work/original/favicon-v1.svg",
      );

      yield* Ref.set(metadataVersion, 2);
      yield* service.update({
        commandId: CommandId.make("command:moved-enrichment:away"),
        projectId,
        workspaceRoot: "/work/temporary",
      });
      yield* service.snapshot;

      yield* Ref.set(metadataVersion, 3);
      yield* service.update({
        commandId: CommandId.make("command:moved-enrichment:return"),
        projectId,
        workspaceRoot: "/work/original",
      });
      assert.equal(
        (yield* waitForProject(
          service,
          projectId,
          (project) => project.faviconPath === "/work/original/favicon-v3.svg",
        )).faviconPath,
        "/work/original/favicon-v3.svg",
      );
    }).pipe(Effect.provide(layerTestFor(layerVersionedMetadata)));
  }),
);

it.effect("resolves a restored icon immediately after reselecting its saved path", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-icon-reselect-" });
    const iconPath = `${cwd}/icon.svg`;
    const metadata = Layer.merge(
      Layer.succeed(RepositoryIdentityResolver.RepositoryIdentityResolver, {
        resolve: () => Effect.succeed(null),
      }),
      ProjectFaviconResolver.layer.pipe(
        Layer.provide(layerWorkspacePaths),
        Layer.provide(T3ProjectFileLoader.layer),
        Layer.provide(NodeServices.layer),
      ),
    );
    yield* Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
      const projectId = ProjectId.make("project:icon-reselect");
      yield* service.create({
        commandId: CommandId.make("command:icon-reselect:create"),
        projectId,
        title: "Icon reselection",
        workspaceRoot: cwd,
      });
      yield* service.update({
        commandId: CommandId.make("command:icon-reselect:missing"),
        projectId,
        faviconPath: "icon.svg",
      });
      assert.isNull(yield* resolver.resolvePath(cwd, "icon.svg"));
      yield* fileSystem.writeFileString(iconPath, '<svg xmlns="http://www.w3.org/2000/svg"/>');
      assert.isNull(yield* resolver.resolvePath(cwd, "icon.svg"));
      yield* service.update({
        commandId: CommandId.make("command:icon-reselect:restored"),
        projectId,
        faviconPath: "icon.svg",
      });
      assert.equal(yield* resolver.resolvePath(cwd, "icon.svg"), iconPath);
    }).pipe(Effect.provide(layerTestFor(metadata)));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("refuses a worktree container as a new project and as a new workspace root", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const processRunner = yield* ProcessRunner.ProcessRunner;
    const fixture = yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-container-" });
    const git = (cwd: string, ...args: ReadonlyArray<string>) =>
      processRunner.run({
        command: "git",
        args: ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...args],
      });
    const source = `${fixture}/source`;
    const container = `${fixture}/container`;
    yield* fileSystem.makeDirectory(source);
    yield* fileSystem.makeDirectory(container);
    yield* git(source, "init", "-b", "develop");
    yield* fileSystem.writeFileString(`${source}/README.md`, "readme\n");
    yield* git(source, "add", "README.md");
    yield* git(source, "commit", "-m", "init");
    yield* git(fixture, "clone", "--bare", source, `${container}/.bare`);
    yield* fileSystem.writeFileString(`${container}/.git`, "gitdir: ./.bare\n");
    yield* git(container, "worktree", "add", "develop", "develop");

    yield* Effect.gen(function* () {
      const service = yield* ProjectService.ProjectService;
      // As cloned the container is bare; Initialize Git or a config edit clears core.bare.
      for (const coreBare of ["true", "false"]) {
        yield* git(container, "config", "core.bare", coreBare);
        const rejected = yield* service
          .create({
            commandId: CommandId.make(`command:container:create:${coreBare}`),
            projectId: ProjectId.make(`project:container:${coreBare}`),
            title: "Container",
            workspaceRoot: container,
          })
          .pipe(Effect.flip);
        assert.equal(rejected._tag, "ProjectInvalidError", `core.bare=${coreBare}`);
        assert.include(rejected.message, "Add one of its worktrees");
        assert.isTrue(Option.isNone(yield* service.getByWorkspaceRoot(container)));
      }

      const projectId = ProjectId.make("project:container:worktree");
      const worktree = yield* service.create({
        commandId: CommandId.make("command:container:worktree"),
        projectId,
        title: "Worktree",
        workspaceRoot: `${container}/develop`,
      });
      const moved = yield* service
        .update({
          commandId: CommandId.make("command:container:move"),
          projectId,
          workspaceRoot: container,
        })
        .pipe(Effect.flip);
      assert.equal(moved._tag, "ProjectInvalidError");
      assert.equal(
        Option.getOrThrow(yield* service.getById(projectId)).workspaceRoot,
        worktree.workspaceRoot,
      );
    }).pipe(Effect.provide(layerTest));
  }).pipe(Effect.provide(ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer)))),
);

it.effect("serializes two projects claiming the same workspace root", () =>
  Effect.gen(function* () {
    const eventSink = yield* EventSink.EventSinkV2;
    const firstReachedCommit = yield* Deferred.make<void>();
    const releaseFirst = yield* Deferred.make<void>();
    const gatedSink = EventSink.EventSinkV2.of({
      ...eventSink,
      commitProjectCommand: (input) =>
        input.projectId === "project:race:first"
          ? Deferred.succeed(firstReachedCommit, undefined).pipe(
              Effect.andThen(Deferred.await(releaseFirst)),
              Effect.andThen(eventSink.commitProjectCommand(input)),
            )
          : eventSink.commitProjectCommand(input),
    });
    const service = yield* ProjectService.make.pipe(
      Effect.provideService(EventSink.EventSinkV2, gatedSink),
    );
    const claim = (name: string) =>
      service.create({
        commandId: CommandId.make(`command:race:${name}`),
        projectId: ProjectId.make(`project:race:${name}`),
        title: name,
        workspaceRoot: "/work/race",
      });
    const first = yield* claim("first").pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(firstReachedCommit);
    const second = yield* claim("second").pipe(
      Effect.flip,
      Effect.forkChild({ startImmediately: true }),
    );
    yield* Effect.yieldNow;
    assert.isUndefined(second.pollUnsafe());
    yield* Deferred.succeed(releaseFirst, undefined);
    assert.equal((yield* Fiber.join(first)).id, "project:race:first");
    assert.equal((yield* Fiber.join(second))._tag, "ProjectConflictError");
  }).pipe(Effect.provide(layerProjectServiceDependencies)),
);

it.effect("only starts one background folder scan per root while discovery is blocked", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const blocked = ProjectId.make("project:blocked");
    const healthy = ProjectId.make("project:healthy");
    const root = yield* fs.makeTempDirectoryScoped();
    const rows = Arr.map([blocked, healthy] as const, (id) => ({
      project_id: id,
      title: id,
      workspace_root: path.join(root, id === blocked ? "blocked" : "healthy"),
      scripts_json: "[]",
      created_at: "2026-10-01T00:00:00.000Z",
      updated_at: "2026-10-01T00:00:00.000Z",
    }));
    yield* sql`INSERT INTO projection_projects ${sql.insert(rows)}`;
    const entered = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const healthyScan = yield* Deferred.make<void>();
    const restarted = yield* Deferred.make<void>();
    let starts = 0;
    const service = yield* ProjectService.make.pipe(
      Effect.provideService(FileSystem.FileSystem, {
        ...fs,
        readFileString: Effect.fnUntraced(function* (file) {
          if (file === path.join(root, "blocked", "bottega.json")) {
            starts++;
            if (starts > 1) {
              yield* Deferred.succeed(restarted, undefined);
            } else {
              yield* Deferred.succeed(entered, undefined);
              yield* Deferred.await(release);
            }
          } else if (file === path.join(root, "healthy", "bottega.json")) {
            yield* Deferred.succeed(healthyScan, undefined);
          }
          return '{"ignoreRepositories":["."]}';
        }),
      }),
    );
    yield* service.getById(blocked);
    yield* Deferred.await(entered);
    yield* TestClock.adjust("31 seconds");
    yield* service.getById(blocked);
    yield* service.getById(healthy);
    yield* Deferred.await(healthyScan);
    assert.equal(starts, 1);
    yield* Deferred.succeed(release, undefined);
    yield* TestClock.adjust("31 seconds");
    yield* service.getById(blocked);
    yield* Deferred.await(restarted);
    assert.equal(starts, 2);
  }).pipe(Effect.provide(layerProjectServiceDependencies)),
);

it.effect("keeps a folder added while a scan of the project folder waited to commit", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.realPath(
      yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-folder-sync-" }),
    );
    const eventSink = yield* EventSink.EventSinkV2;
    const updateReachedCommit = yield* Deferred.make<void>();
    const releaseUpdate = yield* Deferred.make<void>();
    const synced = yield* Deferred.make<void>();
    const trackCommandId = CommandId.make("command:folder-sync:track");
    const gatedSink = EventSink.EventSinkV2.of({
      ...eventSink,
      commitProjectCommand: (input) =>
        input.commandId === trackCommandId
          ? Deferred.succeed(updateReachedCommit, undefined).pipe(
              Effect.andThen(Deferred.await(releaseUpdate)),
              Effect.andThen(eventSink.commitProjectCommand(input)),
            )
          : input.commandId.startsWith("project-folders:")
            ? eventSink
                .commitProjectCommand(input)
                .pipe(Effect.ensuring(Deferred.succeed(synced, undefined)))
            : eventSink.commitProjectCommand(input),
    });
    const service = yield* ProjectService.make.pipe(
      Effect.provideService(EventSink.EventSinkV2, gatedSink),
    );
    const projectId = ProjectId.make("project:folder-sync");
    yield* service.create({
      commandId: CommandId.make("command:folder-sync:create"),
      projectId,
      title: "Folder sync",
      workspaceRoot: root,
    });
    const added = {
      path: yield* fileSystem.realPath(
        yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-elsewhere-" }),
      ),
      name: "Elsewhere",
    };
    const update = yield* service
      .update({ commandId: trackCommandId, projectId, trackedFolders: [added] })
      .pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(updateReachedCommit);
    // The scan starts from a row that does not hold the added folder yet.
    yield* fileSystem.makeDirectory(`${root}/api/.git`, { recursive: true });
    yield* TestClock.adjust("31 seconds");
    yield* service.getById(projectId);
    yield* Deferred.succeed(releaseUpdate, undefined);
    yield* Fiber.join(update);
    yield* Deferred.await(synced);
    assert.deepEqual(Option.getOrThrow(yield* service.getById(projectId)).trackedFolders, [
      { path: path.join(root, "api"), name: "api", discovered: true },
      added,
    ]);
  }).pipe(Effect.provide(layerProjectServiceDependencies)),
);

it.effect("rejects an update that waited on the lock while its project was deleted", () =>
  Effect.gen(function* () {
    const eventSink = yield* EventSink.EventSinkV2;
    const deleteReachedCommit = yield* Deferred.make<void>();
    const releaseDelete = yield* Deferred.make<void>();
    const gatedSink = EventSink.EventSinkV2.of({
      ...eventSink,
      commitProjectCommand: (input) =>
        input.commandType === "project.delete"
          ? Deferred.succeed(deleteReachedCommit, undefined).pipe(
              Effect.andThen(Deferred.await(releaseDelete)),
              Effect.andThen(eventSink.commitProjectCommand(input)),
            )
          : eventSink.commitProjectCommand(input),
    });
    const service = yield* ProjectService.make.pipe(
      Effect.provideService(EventSink.EventSinkV2, gatedSink),
    );
    const sql = yield* SqlClient.SqlClient;
    const projectId = ProjectId.make("project:update-race");
    yield* service.create({
      commandId: CommandId.make("command:update-race:create"),
      projectId,
      title: "Update race",
      workspaceRoot: "/work/update-race",
    });
    const deletion = yield* service
      .delete({ commandId: CommandId.make("command:update-race:delete"), projectId })
      .pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(deleteReachedCommit);
    const updateCommandId = CommandId.make("command:update-race:update");
    const update = yield* service
      .update({ commandId: updateCommandId, projectId, title: "Too late" })
      .pipe(Effect.flip, Effect.forkChild({ startImmediately: true }));
    yield* Effect.yieldNow;
    yield* Deferred.succeed(releaseDelete, undefined);
    assert.isNotNull((yield* Fiber.join(deletion)).deletedAt);
    assert.instanceOf(yield* Fiber.join(update), ProjectService.ProjectNotFoundError);
    const receipts = yield* sql<{ readonly status: string }>`
      SELECT status FROM orchestration_command_receipts WHERE command_id = ${updateCommandId}
    `;
    assert.deepEqual(receipts, [{ status: "rejected" }]);
    const events = yield* sql<{ readonly event_type: string }>`
      SELECT event_type FROM orchestration_events
      WHERE stream_id = ${projectId} ORDER BY sequence ASC
    `;
    assert.deepEqual(
      events.map((event) => event.event_type),
      ["project.created", "project.deleted"],
    );
    assert.equal(
      Option.getOrThrow(yield* service.getById(projectId, { includeDeleted: true })).title,
      "Update race",
    );
  }).pipe(Effect.provide(layerProjectServiceDependencies)),
);

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";

it.effect(
  "creates, updates with local image logo, removes members, and deletes custom project groups",
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const tempDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "project-group-logo-" });
      const logoPath = `${tempDir}/rm-logo.png`;
      yield* fileSystem.writeFile(logoPath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));

      yield* Effect.gen(function* () {
        const service = yield* ProjectService.ProjectService;
        const projectA = ProjectId.make("project:group-a");
        const projectB = ProjectId.make("project:group-b");
        yield* service.create({
          commandId: CommandId.make("command:group:create-a"),
          projectId: projectA,
          title: "Alpha",
          workspaceRoot: "/work/alpha",
        });
        yield* service.create({
          commandId: CommandId.make("command:group:create-b"),
          projectId: projectB,
          title: "Beta",
          workspaceRoot: "/work/beta",
        });

        const created = yield* service.setCustomGroup({
          commandId: CommandId.make("command:group:set-1"),
          name: "RM",
          iconImagePath: logoPath,
          projectIds: [projectA, projectB],
        });
        assert.isNotNull(created.group);
        assert.equal(created.group!.name, "RM");
        assert.equal(created.group!.icon?.kind, "image");
        assert.equal(
          created.group!.icon?.kind === "image" ? created.group!.icon.dataUrl : "",
          `data:image/png;base64,${ONE_PIXEL_PNG_BASE64}`,
        );
        assert.deepEqual(created.updatedProjectIds, [projectA, projectB]);

        // Rename the group by groupId without re-listing projectIds; all current members update.
        const renamed = yield* service.setCustomGroup({
          commandId: CommandId.make("command:group:rename"),
          groupId: created.group!.id,
          name: "RenaissanceMind",
        });
        assert.equal(renamed.group?.name, "RenaissanceMind");
        assert.equal(renamed.group?.icon?.kind, "image");
        assert.deepEqual(renamed.updatedProjectIds, [projectA, projectB]);
        assert.equal(
          Option.getOrThrow(yield* service.getById(projectB)).customGroup?.name,
          "RenaissanceMind",
        );

        // Remove one project from the group.
        const narrowed = yield* service.setCustomGroup({
          commandId: CommandId.make("command:group:remove-b"),
          groupId: created.group!.id,
          removeProjectIds: [projectB],
        });
        assert.isNull(Option.getOrThrow(yield* service.getById(projectB)).customGroup ?? null);
        assert.equal(
          Option.getOrThrow(yield* service.getById(projectA)).customGroup?.id,
          created.group!.id,
        );
        assert.deepEqual(narrowed.updatedProjectIds, [projectA, projectB]);

        // Delete the group across remaining members.
        const deleted = yield* service.setCustomGroup({
          commandId: CommandId.make("command:group:delete"),
          groupId: created.group!.id,
          deleteGroup: true,
        });
        assert.isNull(deleted.group);
        assert.deepEqual(deleted.updatedProjectIds, [projectA]);
        assert.isNull(Option.getOrThrow(yield* service.getById(projectA)).customGroup ?? null);
      }).pipe(Effect.provide(layerTest));
    }).pipe(Effect.provide(NodeServices.layer)),
);
