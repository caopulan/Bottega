// @effect-diagnostics nodeBuiltinImport:off -- verified receipts and private uploads bind to native file descriptors.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  AuthSessionId,
  FilesystemFingerprintInput,
  type FilesystemFingerprintResult,
  type FilesystemPrepareTemporaryCopyInput,
  type ShellOpenTemporaryCopyInput,
  type ShellOpenSyncedFileInput,
  type ShellOpenSyncedFileResult,
  ExternalSyncError,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as Deferred from "effect/Deferred";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ProjectService } from "../project/ProjectService.ts";
import { ExternalLauncher } from "../process/externalLauncher.ts";
import {
  mapSyncFile,
  matchesVerifiedFile,
  observeFile,
  unsafeToLaunch,
  validSyncSegment,
  type VerifiedDigest,
} from "./syncedFileFingerprint.ts";

const encodeFingerprintKey = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Tuple([AuthSessionId, FilesystemFingerprintInput])),
);

const RECEIPT_LIFETIME_MS = 120_000;
const COPY_IDLE_MS = 10 * 60_000;
const OPENED_COPY_LIFETIME_MS = 24 * 60 * 60_000;

interface Receipt extends VerifiedDigest {
  readonly session: AuthSessionId;
  readonly input: FilesystemFingerprintInput;
  readonly expires: number;
}
interface Copy {
  readonly session: AuthSessionId;
  readonly dir: string;
  readonly file: string;
  readonly expected: FilesystemPrepareTemporaryCopyInput;
  hash: NodeCrypto.Hash;
  received: number;
  phase: "uploading" | "ready" | "opened";
  expires: number;
}
const failed = (message: string) => new ExternalSyncError({ message });
const io = <T>(try_: () => Promise<T>) =>
  Effect.tryPromise({ try: try_, catch: () => failed("The sync file is unavailable.") });
const reverify = (reason: string) => ({ status: "reverify_required", reason }) as const;

export const makeSyncedFiles = Effect.fn("WorkspaceFileSystem.makeSyncedFiles")(function* (
  stateDir: string,
  isServerInternalPath: (p: string) => Effect.Effect<boolean>,
) {
  const clock = yield* Clock.Clock;
  const receipts = new Map<string, Receipt>();
  const actions = new Map<
    string,
    { request: string; result: ShellOpenSyncedFileResult; expires: number }
  >();
  const copies = new Map<string, Copy>();
  const locks = yield* KeyedLock.make<string>();
  const discard = async (id: string, copy: Copy) => {
    copies.delete(id);
    await NodeFSP.rm(copy.dir, { recursive: true, force: true });
  };
  yield* Effect.addFinalizer(() =>
    Effect.promise(() => Promise.all([...copies].map(([id, copy]) => discard(id, copy)))),
  );
  yield* Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    for (const [id, copy] of copies) {
      if (copy.expires <= now)
        yield* locks.withLock(
          id,
          Effect.suspend(() =>
            copies.get(id) === copy && copy.expires <= now
              ? io(() => discard(id, copy)).pipe(Effect.ignore({ log: true }))
              : Effect.void,
          ),
        );
    }
  }).pipe(Effect.delay("1 minute"), Effect.forever, Effect.forkScoped);
  const observe = Effect.fn("WorkspaceFileSystem.observeSyncFile")(function* (
    session: AuthSessionId,
    input: FilesystemFingerprintInput,
    issueReceipt: boolean,
  ) {
    const projects = yield* ProjectService;
    const location = yield* projects
      .syncFileLocation(input)
      .pipe(Effect.mapError(() => failed("Could not read the sync project.")));
    if ("reason" in location)
      return { result: { kind: "unmapped", reason: location.reason } } as const;
    const mapped = yield* io(() => mapSyncFile({ ...location, stateDir }, input.target));
    if ("kind" in mapped) return { result: mapped };
    if (yield* isServerInternalPath(mapped.path))
      return { result: { kind: "unmapped", reason: "outside_root" } } as const;
    return yield* io(() =>
      observeFile(
        mapped,
        input.read,
        (verified) => {
          if (!issueReceipt) return "";
          const now = clock.currentTimeMillisUnsafe();
          for (const [id, value] of receipts) {
            if (value.expires > now && receipts.size < 1024) break;
            receipts.delete(id);
          }
          const id = NodeCrypto.randomUUID();
          receipts.set(id, { ...verified, input, session, expires: now + RECEIPT_LIFETIME_MS });
          return id;
        },
        clock.currentTimeMillisUnsafe(),
      ),
    );
  });
  const hashing = new Map<
    string,
    Deferred.Deferred<FilesystemFingerprintResult, ExternalSyncError>
  >();
  const fingerprint = Effect.fn("WorkspaceFileSystem.fingerprint")(function* (
    session: AuthSessionId,
    input: FilesystemFingerprintInput,
  ) {
    const read = observe(session, input, true).pipe(
      Effect.map((observation) => observation.result),
    );
    if (input.read.kind === "stat") return yield* read;
    const key = yield* encodeFingerprintKey([session, input]).pipe(Effect.orDie);
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const active = hashing.get(key);
        if (active) return yield* restore(Deferred.await(active));
        const pending = yield* Deferred.make<FilesystemFingerprintResult, ExternalSyncError>();
        hashing.set(key, pending);
        return yield* restore(read).pipe(
          Effect.onExit((exit) => Deferred.done(pending, exit)),
          Effect.ensuring(Effect.sync(() => hashing.delete(key))),
        );
      }),
    );
  });

  const launchOnce = <E, R>(
    session: AuthSessionId,
    input: ShellOpenSyncedFileInput | ShellOpenTemporaryCopyInput,
    launch: Effect.Effect<ShellOpenSyncedFileResult, E, R>,
  ) => {
    const key = JSON.stringify([session, input.actionId]);
    const request = JSON.stringify(input);
    return locks.withLock(
      key,
      Effect.gen(function* () {
        const now = clock.currentTimeMillisUnsafe();
        for (const [id, value] of actions) {
          if (value.expires > now && actions.size < 1024) break;
          actions.delete(id);
        }
        const prior = actions.get(key);
        if (prior) return prior.request === request ? prior.result : reverify("action_reused");
        const result = yield* launch;
        if (result.status === "opened")
          actions.set(key, { request, result, expires: now + RECEIPT_LIFETIME_MS });
        return result;
      }).pipe(Effect.uninterruptible),
    );
  };

  const openSyncedFile = Effect.fn("WorkspaceFileSystem.openSyncedFile")(function* (
    session: AuthSessionId,
    input: ShellOpenSyncedFileInput,
  ) {
    return yield* launchOnce(
      session,
      input,
      Effect.gen(function* () {
        const receipt = receipts.get(input.receipt);
        if (
          !receipt ||
          receipt.session !== session ||
          receipt.expires <= (yield* Clock.currentTimeMillis) ||
          receipt.digest !== input.expectedDigest ||
          receipt.input.target.kind !== "member"
        )
          return reverify("invalid_receipt");
        const observation = yield* observe(session, receipt.input, false);
        if (
          !("verified" in observation) ||
          !observation.verified ||
          observation.verified.path !== receipt.path ||
          observation.verified.digest !== receipt.digest ||
          observation.verified.fileVersion !== receipt.fileVersion
        )
          return reverify("file_changed");
        if (
          observation.verified.unsafe &&
          !(input.editor === "file-manager" && input.reveal === true)
        )
          return { status: "unsafe_executable", resolvedPath: receipt.path } as const;
        const launcher = yield* ExternalLauncher;
        const project = yield* ProjectService;
        const launched = yield* project
          .withCurrentSyncMember(
            receipt.input,
            Effect.fnUntraced(function* (projectRoot) {
              if (
                receipt.expires <= (yield* Clock.currentTimeMillis) ||
                !(yield* io(() => matchesVerifiedFile(receipt.path, receipt.fileVersion)))
              )
                return false;
              yield* launcher
                .launchEditor({
                  cwd: receipt.path,
                  editor: input.editor,
                  projectRoot,
                  position: {
                    ...(input.line ? { line: input.line } : {}),
                    ...(input.column ? { column: input.column } : {}),
                  },
                  ...(input.reveal !== undefined ? { reveal: input.reveal } : {}),
                })
                .pipe(Effect.withTracerEnabled(false));
              return true;
            }),
          )
          .pipe(Effect.mapError((cause) => failed(cause.message)));
        if (Option.isNone(launched)) return reverify("project_changed");
        if (!launched.value) return reverify("file_changed");
        receipts.delete(input.receipt);
        return { status: "opened", resolvedPath: receipt.path } as const;
      }),
    );
  });

  const prepareTemporaryCopy = Effect.fn("WorkspaceFileSystem.prepareTemporaryCopy")(function* (
    session: AuthSessionId,
    input: FilesystemPrepareTemporaryCopyInput,
  ) {
    if (
      !validSyncSegment(input.fileName, true) ||
      unsafeToLaunch(input.fileName, 0n, new Uint8Array())
    )
      return yield* failed("Select a document with a safe file extension.");
    if (copies.size >= 128) return yield* failed("Too many temporary copies are open.");
    const dir = yield* io(async () =>
      NodeFSP.mkdtemp(NodePath.join(await NodeFSP.realpath(NodeOS.tmpdir()), "bottega-sync-")),
    );
    const id = NodeCrypto.randomUUID();
    const copy: Copy = {
      session,
      dir,
      file: NodePath.join(dir, input.fileName),
      expected: input,
      hash: NodeCrypto.createHash("sha256"),
      received: 0,
      phase: "uploading",
      expires: clock.currentTimeMillisUnsafe() + COPY_IDLE_MS,
    };
    copies.set(id, copy);
    return { copyId: id };
  }, Effect.uninterruptible);

  const uploadTemporaryCopy = Effect.fn("WorkspaceFileSystem.uploadTemporaryCopy")(function* <E>(
    session: AuthSessionId,
    id: string,
    offset: number,
    final: boolean,
    body: Stream.Stream<Uint8Array, E>,
  ) {
    return yield* locks.withLock(
      id,
      Effect.gen(function* () {
        const copy = copies.get(id);
        if (
          !copy ||
          copy.session !== session ||
          copy.phase !== "uploading" ||
          copy.received !== offset
        )
          return yield* failed("Invalid or expired temporary copy upload.");
        yield* Effect.scoped(
          Effect.gen(function* () {
            const file = yield* Effect.acquireRelease(
              io(() => NodeFSP.open(copy.file, offset === 0 ? "ax" : "a", 0o600)),
              (handle) => Effect.promise(() => handle.close()),
            );
            yield* Stream.runForEach(body, (bytes) =>
              Effect.gen(function* () {
                if (copy.received + bytes.byteLength > copy.expected.sizeBytes)
                  return yield* failed("The upload exceeds the declared length.");
                yield* io(() => file.writeFile(bytes));
                copy.hash.update(bytes);
                copy.received += bytes.byteLength;
              }),
            ).pipe(
              Effect.mapError(() =>
                failed(
                  "The temporary copy upload was interrupted or exceeded its declared length.",
                ),
              ),
            );
            if (final) {
              if (
                copy.received !== copy.expected.sizeBytes ||
                copy.hash.digest("hex") !== copy.expected.expectedSha256
              )
                return yield* failed("The temporary copy does not match the source fingerprint.");
              copy.phase = "ready";
            }
            copy.expires = clock.currentTimeMillisUnsafe() + COPY_IDLE_MS;
          }),
        ).pipe(
          Effect.onExit((exit) =>
            exit._tag === "Failure" ? Effect.promise(() => discard(id, copy)) : Effect.void,
          ),
        );
      }),
    );
  });

  const cancelTemporaryCopy = Effect.fn("WorkspaceFileSystem.cancelTemporaryCopy")(function* (
    session: AuthSessionId,
    id: string,
  ) {
    yield* locks.withLock(
      id,
      Effect.suspend(() => {
        const copy = copies.get(id);
        return copy?.session === session && copy.phase !== "opened"
          ? io(() => discard(id, copy))
          : Effect.void;
      }),
    );
  });
  const openTemporaryCopy = Effect.fn("WorkspaceFileSystem.openTemporaryCopy")(function* (
    session: AuthSessionId,
    input: ShellOpenTemporaryCopyInput,
  ) {
    return yield* launchOnce(
      session,
      input,
      locks.withLock(
        input.copyId,
        Effect.gen(function* () {
          const copy = copies.get(input.copyId);
          if (!copy || copy.phase !== "ready" || copy.session !== session)
            return reverify("invalid_copy");
          const result = yield* io(async () => {
            const stat = await NodeFSP.lstat(copy.file, { bigint: true });
            if (!stat.isFile() || Number(stat.size) !== copy.expected.sizeBytes) return null;
            const observation = await observeFile(
              { path: copy.file, segments: [copy.expected.fileName], stat },
              { kind: "sha256", maxBytes: Number.MAX_SAFE_INTEGER },
              () => "",
              clock.currentTimeMillisUnsafe(),
            );
            return observation.verified;
          });
          if (!result || result.digest !== copy.expected.expectedSha256) {
            yield* io(() => discard(input.copyId, copy));
            return reverify("file_changed");
          }
          if (result.unsafe) {
            yield* io(() => discard(input.copyId, copy));
            return { status: "unsafe_executable", resolvedPath: copy.file } as const;
          }
          const launcher = yield* ExternalLauncher;
          yield* launcher.launchEditor({ cwd: copy.file, editor: input.editor, position: {} }).pipe(
            Effect.withTracerEnabled(false),
            Effect.onError(() => Effect.promise(() => discard(input.copyId, copy))),
          );
          copy.phase = "opened";
          copy.expires = clock.currentTimeMillisUnsafe() + OPENED_COPY_LIFETIME_MS;
          return { status: "opened", resolvedPath: copy.file } as const;
        }),
      ),
    );
  });
  return {
    fingerprint,
    openSyncedFile,
    prepareTemporaryCopy,
    uploadTemporaryCopy,
    cancelTemporaryCopy,
    openTemporaryCopy,
  };
});

export type SyncedFiles = Effect.Success<ReturnType<typeof makeSyncedFiles>>;
