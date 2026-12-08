import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { mediaMimeTypeFromExtension } from "@renaissancemind/shared/filePreview";

import {
  VcsRepositoryDetectionError,
  VcsUnsupportedOperationError,
  type ReviewBranchCommitsInput,
  type ReviewBranchCommitsResult,
  type ReviewDiffFileContentsInput,
  type ReviewDiffFileContentsResult,
  type ReviewDiffImageContentsInput,
  type ReviewDiffImageContentsResult,
  type ReviewDiffPreviewError,
  type ReviewDiffPreviewInput,
  type ReviewDiffPreviewResult,
} from "@renaissancemind/contracts";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const WORKSPACE_BOUND_SUBJECTS = {
  "ReviewService.getBranchCommits": "commit list",
  "ReviewService.getDiffPreview": "diff preview",
  "ReviewService.getDiffFileContents": "diff file contents",
  "ReviewService.getDiffImageContents": "diff image contents",
} as const;

const REVIEW_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
const isVcsUnsupportedOperationError = Schema.is(VcsUnsupportedOperationError);

export class ReviewService extends Context.Service<
  ReviewService,
  {
    readonly getBranchCommits: (
      input: ReviewBranchCommitsInput,
    ) => Effect.Effect<ReviewBranchCommitsResult, ReviewDiffPreviewError>;
    readonly getDiffPreview: (
      input: ReviewDiffPreviewInput,
    ) => Effect.Effect<ReviewDiffPreviewResult, ReviewDiffPreviewError>;
    readonly getDiffFileContents: (
      input: ReviewDiffFileContentsInput,
    ) => Effect.Effect<ReviewDiffFileContentsResult, ReviewDiffPreviewError>;
    readonly getDiffImageContents: (
      input: ReviewDiffImageContentsInput,
    ) => Effect.Effect<ReviewDiffImageContentsResult, ReviewDiffPreviewError>;
  }
>()("bottega/review/ReviewService") {}

/** @public */
export const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const vcsRegistry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;

  const canonicalizePath = (value: string) => {
    const resolvedPath = path.resolve(value);
    return fileSystem.realPath(resolvedPath).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          cause.reason._tag === "NotFound"
            ? Effect.succeed(resolvedPath)
            : Effect.fail(
                new VcsRepositoryDetectionError({
                  operation: "ReviewService.assertWorkspaceBoundCwd.canonicalizePath",
                  cwd: resolvedPath,
                  detail: "Failed to resolve a path while validating the review workspace.",
                  cause,
                }),
              ),
      }),
    );
  };

  const assertWorkspaceBoundCwd = Effect.fn("ReviewService.assertWorkspaceBoundCwd")(function* (
    operation: keyof typeof WORKSPACE_BOUND_SUBJECTS,
    cwd: string,
  ) {
    const [candidate, workspaceRoot] = yield* Effect.all([
      canonicalizePath(cwd),
      canonicalizePath(config.cwd),
    ]);
    if (
      KnownWorkspaces.isWithinRoot(path, candidate, workspaceRoot) ||
      (yield* knownWorkspaces.contains(candidate))
    ) {
      return;
    }

    return yield* new VcsRepositoryDetectionError({
      operation,
      cwd,
      detail: `Review ${WORKSPACE_BOUND_SUBJECTS[operation]} cwd must stay within the configured workspace root.`,
    });
  });

  const imageError = (detail: string) =>
    new VcsUnsupportedOperationError({
      operation: "ReviewService.getDiffImageContents",
      kind: "git",
      detail,
    });

  const runGit: (
    cwd: string,
    args: readonly string[],
  ) => Effect.Effect<Buffer, VcsUnsupportedOperationError> = (cwd, args) =>
    Effect.scoped(
      Effect.gen(function* () {
        const child = yield* spawner.spawn(ChildProcess.make("git", args, { cwd }));
        const collect = <E>(stream: Stream.Stream<Uint8Array, E>) => {
          const chunks: Uint8Array[] = [];
          let size = 0;
          return Stream.runForEach(stream, (chunk) =>
            Effect.suspend(() => {
              size += chunk.byteLength;
              if (size > REVIEW_IMAGE_MAX_BYTES)
                return Effect.fail(imageError("Image diff content exceeds the 12 MB limit."));
              chunks.push(chunk);
              return Effect.void;
            }),
          ).pipe(Effect.map(() => Buffer.concat(chunks)));
        };
        const [stdout, stderr, exitCode] = yield* Effect.all(
          [collect(child.stdout), collect(child.stderr), child.exitCode],
          { concurrency: "unbounded" },
        );
        if (exitCode !== 0) {
          return yield* imageError(
            stderr.toString("utf8").trim() ||
              `Git could not read the requested image: ${args.join(" ")}`,
          );
        }
        return stdout;
      }),
    ).pipe(
      Effect.mapError((cause) =>
        isVcsUnsupportedOperationError(cause)
          ? cause
          : imageError("Could not run Git while reading the image diff."),
      ),
    );

  const readRevision: (
    input: ReviewDiffImageContentsInput,
    revision: string,
    filePath: string,
  ) => Effect.Effect<Buffer, VcsUnsupportedOperationError> = (input, revision, filePath) =>
    runGit(input.cwd, ["show", "--end-of-options", `${revision}:${filePath}`]);

  const readWorkingTree = Effect.fn("readWorkingTree")((input: ReviewDiffImageContentsInput) =>
    Effect.gen(function* () {
      const root = path.resolve(input.cwd);
      const target = path.resolve(root, input.newPath);
      const [realRoot, realTarget] = yield* Effect.all([
        fileSystem.realPath(root),
        fileSystem.realPath(target),
      ]);
      if (!KnownWorkspaces.isWithinRoot(path, realTarget, realRoot))
        return yield* imageError("The image path resolves outside the review workspace.");
      const info = yield* fileSystem.stat(realTarget);
      if (info.type !== "File") return yield* imageError("The diff image is not a regular file.");
      if (info.size > BigInt(REVIEW_IMAGE_MAX_BYTES))
        return yield* imageError("Image diff content exceeds the 12 MB limit.");
      return yield* fileSystem.readFile(realTarget);
    }).pipe(
      Effect.mapError((cause) =>
        isVcsUnsupportedOperationError(cause)
          ? cause
          : imageError("Could not read the working-tree image."),
      ),
    ),
  );

  const asImage = (filePath: string, bytes: Uint8Array) => {
    const mimeType = mediaMimeTypeFromExtension(filePath.slice(filePath.lastIndexOf(".")));
    if (!mimeType?.startsWith("image/")) return null;
    return {
      mimeType,
      dataUrl: `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`,
    };
  };

  const getDiffImageContents: ReviewService["Service"]["getDiffImageContents"] = Effect.fn(
    "ReviewService.getDiffImageContents",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getDiffImageContents", input.cwd);
    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (handle?.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.getDiffImageContents",
        kind: handle?.kind ?? "unknown",
        detail: "Image diffs require a Git repository.",
      });
    }
    if (
      asImage(input.oldPath, new Uint8Array()) === null &&
      input.changeType !== "new" &&
      input.changeType !== "deleted"
    ) {
      return yield* imageError("The previous file is not a supported image.");
    }
    if (asImage(input.newPath, new Uint8Array()) === null && input.changeType !== "deleted") {
      return yield* imageError("The changed file is not a supported image.");
    }

    let oldRevision: string;
    let newRevision: string | null = null;
    if (input.sourceKind === "commit") {
      if (!input.headRef) return yield* imageError("The selected commit is no longer available.");
      oldRevision = `${input.headRef}^`;
      newRevision = input.headRef;
    } else {
      oldRevision = (yield* runGit(input.cwd, [
        "merge-base",
        input.baseRef ?? "HEAD",
        input.headRef ?? "HEAD",
      ]))
        .toString("utf8")
        .trim();
      if (input.headRevisionOnly) {
        if (!input.headRef)
          return yield* imageError("The pull request head is no longer available.");
        newRevision = input.headRef;
      }
    }
    const readOld = () =>
      input.changeType === "new"
        ? Effect.succeed(null)
        : Effect.map(readRevision(input, oldRevision, input.oldPath), (bytes) =>
            asImage(input.oldPath, bytes),
          );
    const readNew = () =>
      input.changeType === "deleted"
        ? Effect.succeed(null)
        : newRevision !== null
          ? Effect.map(readRevision(input, newRevision, input.newPath), (bytes) =>
              asImage(input.newPath, bytes),
            )
          : Effect.map(readWorkingTree(input), (bytes) => asImage(input.newPath, bytes));
    const [oldImage, newImage] = yield* Effect.all([readOld(), readNew()], { concurrency: 2 });
    return { oldImage, newImage };
  });

  const getBranchCommits: ReviewService["Service"]["getBranchCommits"] = Effect.fn(
    "ReviewService.getBranchCommits",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getBranchCommits", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (!handle) return { commits: [], truncated: false };
    if (handle.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.getBranchCommits",
        kind: handle.kind,
        detail: "Review commit lists require a Git repository.",
      });
    }
    return yield* git.getReviewBranchCommits(input);
  });

  const getDiffPreview: ReviewService["Service"]["getDiffPreview"] = Effect.fn(
    "ReviewService.getDiffPreview",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getDiffPreview", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (!handle) {
      return {
        cwd: input.cwd,
        generatedAt: yield* DateTime.now,
        sources: [],
      };
    }

    return yield* git.getReviewDiffPreview(input);
  });

  const getDiffFileContents: ReviewService["Service"]["getDiffFileContents"] = Effect.fn(
    "ReviewService.getDiffFileContents",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getDiffFileContents", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (handle?.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.getDiffFileContents",
        kind: handle?.kind ?? "unknown",
        detail: "Unchanged diff expansion currently requires a Git repository.",
      });
    }

    return yield* git.getReviewDiffFileContents(input);
  });

  return ReviewService.of({
    getBranchCommits,
    getDiffPreview,
    getDiffFileContents,
    getDiffImageContents,
  });
});

export const layer = Layer.effect(ReviewService, make);
