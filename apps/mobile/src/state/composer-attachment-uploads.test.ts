import {
  AuthOrchestrationOperateScope,
  type AuthSessionState,
  CommandId,
  EnvironmentId,
  MessageId,
  ThreadId,
} from "@renaissancemind/contracts";
import { openClawAttachmentDraft } from "@renaissancemind/client-runtime/openClawChat";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { afterEach, beforeEach, vi } from "vite-plus/test";

type UploadOptions = {
  signal: AbortSignal;
  onProgress?: (progress: { bytesSent: number; totalBytes: number }) => void;
};
type DraftFault = "decode" | "read" | "write" | null;

const native = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  server: new Map<string, Uint8Array | null>(),
  deleted: [] as string[],
  fault: null as DraftFault,
  canOperate: true,
  nextId: 0,
  nextUuid: 0,
  remove: Symbol("remove"),
  checkHttpOrigin: Symbol("check-http-origin"),
  transfer:
    vi.fn<(uri: string, url: string, options: UploadOptions) => Promise<{ status: number }>>(),
}));

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useRef: <A>(current: A) => ({ current }),
}));
vi.mock("../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../lib/rootNavigation", () => ({ rootNavigationRef: { dispatch: vi.fn() } }));
vi.mock("@react-navigation/native", () => ({ StackActions: {} }));
vi.mock("../features/sharing/share-suggestions", () => ({
  donateCollaborationRoomShareSuggestion: async () => {},
}));
vi.mock("expo-document-picker", () => ({
  getDocumentAsync: async () => ({
    canceled: false,
    assets: [{ name: file.name, mimeType: file.mimeType, size: file.sizeBytes, uri: file.fileUri }],
  }),
}));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: (atom: Parameters<typeof appAtomRegistry.get>[0]) => appAtomRegistry.get(atom),
}));
vi.mock("expo-file-system", () => {
  const uriOf = (parent: string | { uri: string }) =>
    typeof parent === "string" ? parent : parent.uri;
  class Directory {
    readonly uri: string;
    constructor(parent: string | { uri: string }, name?: string) {
      this.uri = [uriOf(parent), name].filter(Boolean).join("/");
    }
    create() {}
    list() {
      return [...native.files.keys()]
        .filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => new File(uri));
    }
  }
  class File {
    readonly uri: string;
    readonly name: string;
    readonly parentDirectory: Directory;
    constructor(parent: string | { uri: string }, name?: string) {
      this.uri = [uriOf(parent), name].filter(Boolean).join("/");
      this.name = this.uri.split("/").at(-1)!;
      this.parentDirectory = new Directory(this.uri.slice(0, this.uri.lastIndexOf("/")));
    }
    get exists() {
      return native.files.has(this.uri);
    }
    get size() {
      return native.files.get(this.uri)?.length ?? null;
    }
    async copy(destination: File) {
      native.files.set(destination.uri, native.files.get(this.uri)!);
    }
    create() {
      native.files.set(this.uri, new Uint8Array());
    }
    async text() {
      if (native.fault === "read" && this.uri.endsWith("/composer-drafts/drafts.json")) {
        throw new Error("EACCES: drafts.json");
      }
      return Buffer.from(native.files.get(this.uri)!).toString("utf8");
    }
    write(value: string, options?: { encoding?: string }) {
      if (native.fault === "write" && this.uri.includes("/composer-drafts/")) {
        throw new Error("ENOSPC");
      }
      native.files.set(
        this.uri,
        Buffer.from(value, options?.encoding === "base64" ? "base64" : "utf8"),
      );
    }
    moveSync(destination: File) {
      native.files.set(destination.uri, native.files.get(this.uri)!);
      native.files.delete(this.uri);
    }
    delete() {
      native.files.delete(this.uri);
    }
    upload(url: string, options: UploadOptions) {
      return native.transfer(this.uri, url, options);
    }
    open() {
      return { close() {} };
    }
  }
  return {
    Directory,
    File,
    FileMode: { ReadOnly: "r" },
    Paths: { document: new Directory("file:///documents"), cache: new Directory("file:///cache") },
    UploadType: { BINARY_CONTENT: 0 },
  };
});
vi.mock("../lib/uuid", () => ({
  uuidv4: () => `upload-${++native.nextUuid}`,
  randomHex: () => "abcd",
}));
vi.mock("../features/sharing/incoming-share-storage", () => ({
  loadIncomingShareDrafts: async () => [],
}));
vi.mock("./entities", () => ({
  useProjects: () => [],
  useServerConfigs: () => new Map([["environment-1", config]]),
  useThreadShells: () => [],
  useVisibleThreadShells: () => [],
}));
vi.mock("./projects", () => ({ environmentProjects: {} }));
vi.mock("./workspace", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    workspaceConnections: {
      isReadyAtom: Atom.make(true),
      environmentsAtom: Atom.make((get) => [
        { environmentId, connectionState: get(connected) ? "connected" : "connecting" },
        { environmentId: "other", connectionState: "connected" },
      ]),
    },
  };
});
vi.mock("./server", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    serverEnvironment: { configValueAtom: Atom.family(() => Atom.make(null)) },
    environmentServerConfigsAtom: Atom.make((get) =>
      get(connected) ? new Map([[environmentId, config]]) : new Map(),
    ),
  };
});
vi.mock("./git", () => ({ gitEnvironment: {} }));
vi.mock("./threads", () => ({ threadEnvironment: {} }));
vi.mock("./orchestration", () => ({ orchestrationEnvironment: {} }));
vi.mock("./use-atom-command", () => ({ useAtomCommand: () => async () => undefined }));
vi.mock("../connection/runtime", () => ({ connectionAtomRuntime: {} }));
vi.mock("./session", async (importOriginal) => {
  const session = await importOriginal<typeof import("./session")>();
  return {
    ...session,
    readEnvironmentScope: (id: EnvironmentId) =>
      native.canOperate &&
      session.sessionHasScope(appAtomRegistry.get(grant(id)), AuthOrchestrationOperateScope),
    readEnvironmentScopeDenied: (id: EnvironmentId) => {
      const auth = appAtomRegistry.get(grant(id));
      return (
        !native.canOperate ||
        (AsyncResult.isSuccess(auth) &&
          !session.sessionHasScope(auth, AuthOrchestrationOperateScope))
      );
    },
    environmentSession: {
      preparedConnectionValueAtom: (id: EnvironmentId) => prepared(id),
      sessionStateAtom: (id: EnvironmentId) => grant(id),
      transportSessionAtom: (id: EnvironmentId) => transport(id),
    },
  };
});
vi.mock("./attachments", async () => {
  const Effect = await import("effect/Effect");
  return {
    attachmentEnvironment: {
      createUploadUrl: {
        run: () =>
          Effect.sync(() => {
            const id = `pending-${++native.nextId}`;
            native.server.set(id, null);
            return { attachmentId: id, relativeUrl: `/upload/${id}`, expiresAt: 1 };
          }),
      },
      remove: native.remove,
      checkHttpOrigin: native.checkHttpOrigin,
    },
  };
});
vi.mock("./assets", () => ({ assetEnvironment: { createUrl: (input: unknown) => input } }));
vi.mock("@renaissancemind/client-runtime/state/runtime", async (importOriginal) => {
  const Effect = await import("effect/Effect");
  return {
    ...(await importOriginal<typeof import("@renaissancemind/client-runtime/state/runtime")>()),
    createEnvironmentRpcCommand: () => Symbol("rpc-command"),
    awaitAtomResult: (
      _registry: unknown,
      query: { input: { resource: { attachmentId: string } } },
    ) =>
      Effect.suspend(() =>
        native.server.get(query.input.resource.attachmentId)
          ? Effect.succeed({})
          : Effect.fail({ _tag: "AssetAttachmentNotFoundError" }),
      ),
    runAtomCommand: async (
      _registry: unknown,
      command: unknown,
      target: { input: { attachmentId?: string } },
    ) => {
      if (command === native.checkHttpOrigin) return { _tag: "Success", value: undefined };
      if (command === native.remove && target.input.attachmentId) {
        native.deleted.push(target.input.attachmentId);
        native.server.delete(target.input.attachmentId);
        return { _tag: "Success", value: undefined };
      }
      throw new Error("Unexpected RPC command");
    },
  };
});
vi.mock("./use-thread-outbox", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    editingQueuedMessageIdsAtom: Atom.make<Record<string, boolean>>({}).pipe(Atom.keepAlive),
    dispatchingQueuedMessageIdsAtom: Atom.make<Record<string, true>>({}).pipe(Atom.keepAlive),
    useThreadOutboxMessages: () =>
      appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
    retryingQueuedMessageIdsAtom: Atom.make({}).pipe(Atom.keepAlive),
    threadOutboxShellStatusesAtom: Atom.make(new Map()),
  };
});

import {
  composerAttachmentUploadBlockReason,
  composerAttachmentsStillUploading,
  composerAttachmentUploadKey,
} from "../lib/composerAttachmentUploadQueue";
import type { DraftComposerAttachment } from "../lib/composerImages";
import { enqueueOpenClawAttachmentUpload } from "../features/bots/openclaw/openClawAttachmentUpload";
import { deliverIncomingShareToChoice } from "../features/sharing/deliverIncomingShare";
import { appAtomRegistry } from "./atom-registry";
import {
  composerAttachmentUploadRequests,
  composerAttachmentUploadsAtom,
  createComposerAttachmentUploadWorker,
} from "./composer-attachment-uploads";
import {
  enqueueThreadOutboxMessage,
  flattenQueuedThreadMessages,
  flushThreadOutbox,
  threadOutboxManager,
} from "./thread-outbox";
import type { QueuedThreadMessage } from "./thread-outbox-model";
import * as drafts from "./use-composer-drafts";
import { useComposerAttachmentActions } from "./use-composer-attachment-actions";
import { prepareQueuedMessageAttachments } from "./threadOutboxDelivery";

const environmentId = EnvironmentId.make("environment-1");
const connected = Atom.make(true).pipe(Atom.keepAlive);
const origin = { httpBaseUrl: "https://environment.example/" };
const prepared = Atom.family((_id: EnvironmentId) =>
  Atom.make(Option.some(origin)).pipe(Atom.keepAlive),
);
const transport = Atom.family((_id: EnvironmentId) =>
  Atom.make(AsyncResult.success(Option.some({}))).pipe(Atom.keepAlive),
);
const allowed: AuthSessionState = {
  authenticated: true,
  scopes: [AuthOrchestrationOperateScope],
  auth: {
    policy: "remote-reachable",
    bootstrapMethods: [],
    sessionMethods: [],
    sessionCookieName: "session",
  },
};
const grant = Atom.family((_id: EnvironmentId) =>
  Atom.make<AsyncResult.AsyncResult<AuthSessionState>>(AsyncResult.success(allowed)).pipe(
    Atom.keepAlive,
  ),
);
const draftKey = "environment-1:thread-1";
const draftsUri = "file:///documents/composer-drafts/drafts.json";
const config = { environment: { capabilities: { fileAttachments: { maxUploadBytes: 1024 } } } };
const image: DraftComposerAttachment = {
  id: "image-1",
  type: "image",
  name: "photo.png",
  mimeType: "image/png",
  sizeBytes: 3,
  dataUrl: "data:image/png;base64,YWJj",
  previewUri: "data:image/png;base64,YWJj",
};
const file = {
  id: "share-1-file-0",
  type: "file",
  name: "spec.pdf",
  mimeType: "application/pdf",
  sizeBytes: 3,
  fileUri: "file:///documents/t3-composer-attachments/spec.pdf",
} as const;
const botDraft = openClawAttachmentDraft(JSON.stringify([environmentId, "chat"]));
function enqueueBotAttachment(draft: DraftComposerAttachment) {
  return enqueueOpenClawAttachmentUpload({
    env: environmentId,
    draftKey: "chat",
    draft,
    sizeError: "Too large",
    uploadError: "Upload failed",
  });
}
let disposeWorker: (() => void) | undefined;

function worker() {
  const { queue, dispose } = createComposerAttachmentUploadWorker();
  disposeWorker = dispose;
  return queue;
}

function sendInput() {
  return {
    environmentId,
    attachments: drafts.getComposerDraftSnapshot(draftKey).attachments,
    connected: true,
    serverConfig: config,
    states: appAtomRegistry.get(composerAttachmentUploadsAtom),
  };
}

function queuedMessage(): QueuedThreadMessage {
  return {
    environmentId,
    threadId: ThreadId.make("thread-1"),
    messageId: MessageId.make("message-1"),
    commandId: CommandId.make("command-1"),
    text: "Look at this",
    attachments: drafts.getComposerDraftSnapshot(draftKey).attachments,
    createdAt: "2026-10-17T00:00:00.000Z",
  };
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  native.files.clear();
  native.server.clear();
  native.deleted.length = 0;
  native.fault = null;
  native.canOperate = true;
  native.nextId = 0;
  native.nextUuid = 0;
  appAtomRegistry.set(connected, true);
  appAtomRegistry.set(prepared(environmentId), Option.some(origin));
  appAtomRegistry.set(transport(environmentId), AsyncResult.success(Option.some({})));
  appAtomRegistry.set(grant(environmentId), AsyncResult.success(allowed));
  native.files.set(draftsUri, Buffer.from('{"schemaVersion":1,"drafts":{}}'));
  native.files.set(file.fileUri, Buffer.from("pdf"));
  appAtomRegistry.set(botDraft, { kind: "clear" });
  drafts.resetComposerDraftsLoadState();
  appAtomRegistry.set(drafts.composerDraftsAtom, {
    [draftKey]: { text: "Look at this", attachments: [image] },
  });
  appAtomRegistry.set(threadOutboxManager.queuedMessagesByThreadKeyAtom, {});
  await drafts.flushComposerDrafts();
  await threadOutboxManager.load();
  native.transfer.mockReset();
  native.transfer.mockImplementation(async (uri, url, options) => {
    const bytes = native.files.get(uri)!;
    options.onProgress?.({ bytesSent: bytes.length, totalBytes: bytes.length });
    native.server.set(url.split("/").at(-1)!, bytes);
    return { status: 204 };
  });
});

afterEach(async () => {
  disposeWorker?.();
  disposeWorker = undefined;
  native.fault = null;
  native.files.set(draftsUri, Buffer.from('{"schemaVersion":1,"drafts":{}}'));
  drafts.resetComposerDraftsLoadState();
  await drafts.flushComposerDrafts();
  await flushThreadOutbox();
  vi.restoreAllMocks();
});

function uploadState() {
  return appAtomRegistry.get(composerAttachmentUploadsAtom)[
    composerAttachmentUploadKey(environmentId, image.id)
  ];
}

it("keeps files picked offline and uploads them with the draft photo when the origin arrives", async () => {
  appAtomRegistry.set(connected, false);
  appAtomRegistry.set(prepared(environmentId), Option.none());
  const queue = worker();
  await useComposerAttachmentActions({ draftKey, serverConfig: null }).onPickDraftFiles();
  expect(drafts.getComposerDraftSnapshot(draftKey).attachments).toHaveLength(2);
  appAtomRegistry.set(connected, true);
  await queue.settled();
  expect(uploadState()).toBeUndefined();
  expect(native.nextId).toBe(0);
  appAtomRegistry.set(grant(environmentId), AsyncResult.waiting(AsyncResult.success(allowed)));
  appAtomRegistry.set(prepared(environmentId), Option.some(origin));
  await queue.settled();
  expect(native.nextId).toBe(0);
  appAtomRegistry.set(grant(environmentId), AsyncResult.success(allowed));
  await queue.settled();
  expect(uploadState()).toEqual({ status: "ready" });
  expect(native.transfer).toHaveBeenCalledTimes(2);
  expect([...native.server.values()]).toContainEqual(Buffer.from("pdf"));
});

it("retries a disconnected thread upload when a new socket replaces the old one in place", async () => {
  const failed = Promise.withResolvers<void>();
  native.transfer.mockImplementationOnce(async () => {
    failed.resolve();
    throw new Error("Network unavailable");
  });
  const queue = worker();
  await failed.promise;
  appAtomRegistry.set(
    transport(environmentId),
    AsyncResult.success(Option.some({ id: "replacement" })),
  );
  await queue.settled();
  expect(uploadState()).toEqual({ status: "ready" });
  appAtomRegistry.set(transport(environmentId), AsyncResult.success(Option.some({ id: "next" })));
  await queue.settled();
  expect(native.transfer).toHaveBeenCalledTimes(2);
});

it("accepts a share into a room offline and uploads its file and photo once authorized", async () => {
  appAtomRegistry.set(connected, false);
  appAtomRegistry.set(grant(environmentId), AsyncResult.initial());
  appAtomRegistry.set(prepared(environmentId), Option.none());
  await deliverIncomingShareToChoice(
    {
      id: "share-1",
      createdAt: "2026-10-17T00:00:00.000Z",
      schemaVersion: 1,
      text: "",
      attachments: [file, image],
      warnings: [],
    },
    { kind: "room", environmentId, roomId: "chat", title: "Room" },
    { consumeShare: async () => {} },
  );
  expect(appAtomRegistry.get(botDraft).map((row) => row.state)).toEqual(["uploading", "uploading"]);
  appAtomRegistry.set(connected, true);
  appAtomRegistry.set(prepared(environmentId), Option.some(origin));
  expect(native.nextId).toBe(0);
  expect(native.files.has(file.fileUri)).toBe(true);
  const settled = Promise.withResolvers<void>();
  const stop = appAtomRegistry.subscribe(botDraft, (rows) => {
    if (rows.every((row) => row.state !== "uploading")) settled.resolve();
  });
  appAtomRegistry.set(grant(environmentId), AsyncResult.success(allowed));
  await settled.promise.finally(stop);
  expect(appAtomRegistry.get(botDraft)).toMatchObject([
    { state: "ready", attachment: { type: "file", name: file.name } },
    { state: "ready", attachment: { type: "image", name: image.name } },
  ]);
  expect(native.transfer).toHaveBeenCalledTimes(2);
  expect([...native.server.values()]).toContainEqual(Buffer.from("pdf"));
});

it("drops a bot file removed while offline without uploading it on reconnect", async () => {
  appAtomRegistry.set(connected, false);
  const upload = enqueueBotAttachment(file);
  appAtomRegistry.set(botDraft, { kind: "remove", id: file.id });
  appAtomRegistry.set(connected, true);
  await upload;
  expect(native.transfer).not.toHaveBeenCalled();
  expect(appAtomRegistry.get(botDraft)).toEqual([]);
  expect(native.files.has(file.fileUri)).toBe(false);
});

it("cancels a stalled bot upload and uses the replacement session's origin", async () => {
  const started = Promise.withResolvers<void>();
  const aborted = Promise.withResolvers<void>();
  native.transfer.mockImplementationOnce((_uri, _url, { signal }) => {
    started.resolve();
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        aborted.resolve();
        reject(new Error("cancelled"));
      });
    });
  });
  const upload = enqueueBotAttachment(file);
  await started.promise;
  appAtomRegistry.set(transport(environmentId), AsyncResult.success(Option.none()));
  await aborted.promise;
  expect(appAtomRegistry.get(botDraft)[0]?.state).toBe("uploading");
  expect(native.files.has(file.fileUri)).toBe(true);
  appAtomRegistry.set(
    prepared(environmentId),
    Option.some({ httpBaseUrl: "https://new.example/" }),
  );
  appAtomRegistry.set(transport(environmentId), AsyncResult.success(Option.some({})));
  await upload;
  expect(native.transfer).toHaveBeenCalledTimes(2);
  expect(native.transfer.mock.calls[1]?.[1]).toBe("https://new.example/upload/pending-2");
  expect(native.deleted).toEqual(["pending-1"]);
  expect(native.files.has(file.fileUri)).toBe(false);
  expect(appAtomRegistry.get(botDraft)[0]).toMatchObject({
    state: "ready",
    attachment: { id: "pending-2" },
  });
});

it("retries a bot file when its native upload detects a disconnect before the socket does", async () => {
  const failed = Promise.withResolvers<void>();
  native.transfer.mockImplementationOnce(async () => {
    failed.resolve();
    throw new Error("Network unavailable");
  });
  const upload = enqueueBotAttachment(file);
  await failed.promise;
  appAtomRegistry.set(connected, false);
  appAtomRegistry.set(connected, true);
  await upload;
  expect(appAtomRegistry.get(botDraft)[0]).toMatchObject({ state: "ready" });
  expect(native.transfer).toHaveBeenCalledTimes(2);
});

it.each(["permission", "http"] as const)(
  "reports a confirmed bot %s rejection instead of waiting for a reconnect",
  async (failure) => {
    if (failure === "permission")
      appAtomRegistry.set(grant(environmentId), AsyncResult.success({ ...allowed, scopes: [] }));
    else native.transfer.mockResolvedValueOnce({ status: 413 });
    await enqueueBotAttachment(file);
    expect(appAtomRegistry.get(botDraft)[0]).toMatchObject({ state: "failed" });
    expect(native.nextId).toBe(failure === "permission" ? 0 : 1);
    expect(native.server.size).toBe(0);
  },
);

it.effect.each(["decode", "write"] as const)(
  "keeps an accepted upload ready when the draft %s fails",
  (fault) =>
    Effect.gen(function* () {
      native.fault = fault;
      if (fault === "decode")
        native.files.set(draftsUri, Buffer.from('{"schemaVersion":1,"drafts":'));
      drafts.resetComposerDraftsLoadState();
      const queue = worker();
      yield* Effect.promise(() => queue.settled());
      expect(uploadState()).toEqual({ status: "ready" });
      expect(native.deleted).toEqual([]);
      expect(composerAttachmentUploadBlockReason(sendInput())).toBeNull();
      expect(composerAttachmentsStillUploading(sendInput())).toBe(false);

      const message = queuedMessage();
      expect(message.attachments[0]?.uploadedAttachmentId).toBe("pending-1");
      yield* Effect.promise(() => enqueueThreadOutboxMessage(message));
      const prepared = yield* prepareQueuedMessageAttachments(message);
      expect(prepared.status).toBe("ready");
      if (prepared.status !== "ready") throw new Error("Outbox preparation abandoned");
      expect(prepared.prepared.pendingAttachmentIds).toEqual(["pending-1"]);
      expect(native.transfer).toHaveBeenCalledTimes(1);
    }),
);

it.effect("uploads again at send time when the server swept a finished upload", () =>
  Effect.gen(function* () {
    const queue = worker();
    yield* Effect.promise(() => queue.settled());
    expect(uploadState()).toEqual({ status: "ready" });
    // The server sweeps pending uploads nothing claimed, here while the draft sat unsent.
    native.server.delete("pending-1");

    const message = queuedMessage();
    yield* Effect.promise(() => enqueueThreadOutboxMessage(message));
    const prepared = yield* prepareQueuedMessageAttachments(message);
    expect(prepared.status).toBe("ready");
    if (prepared.status !== "ready") throw new Error("Outbox preparation abandoned");
    expect(prepared.prepared.pendingAttachmentIds).toEqual(["pending-2"]);
    expect(native.transfer).toHaveBeenCalledTimes(2);
  }),
);

it("keeps an upload running when its message is sent mid-upload and records it on the message", async () => {
  const transferStarted = Promise.withResolvers<void>();
  const finishTransfer = Promise.withResolvers<{ status: number }>();
  native.transfer.mockImplementationOnce(async (uri, url) => {
    native.server.set(url.split("/").at(-1)!, native.files.get(uri)!);
    transferStarted.resolve();
    return finishTransfer.promise;
  });
  const queue = worker();
  await transferStarted.promise;

  // Send enqueues the message, then clears the draft that owned the upload.
  await enqueueThreadOutboxMessage(queuedMessage());
  drafts.clearComposerDraftContent(draftKey, { deferAttachmentCleanup: true });
  finishTransfer.resolve({ status: 204 });
  await queue.settled();

  expect(native.transfer).toHaveBeenCalledOnce();
  expect(native.deleted).toEqual([]);
  const [queued] = flattenQueuedThreadMessages(
    appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
  );
  expect(queued?.attachments[0]?.uploadedAttachmentId).toBe("pending-1");
});

it.each(["http", "permission"] as const)(
  "keeps a real %s upload failure blocking Send",
  async (failure) => {
    if (failure === "http") native.transfer.mockResolvedValueOnce({ status: 503 });
    if (failure === "permission") native.canOperate = false;
    const queue = worker();
    await queue.settled();
    expect(composerAttachmentUploadBlockReason(sendInput())).toBe(
      "Retry or remove the failed attachment",
    );
    expect([...native.server.values()]).toEqual([]);
  },
);

it("keeps an unexpected draft flush error blocking Send", async () => {
  vi.spyOn(drafts, "flushComposerDrafts").mockRejectedValueOnce(
    new Error("Unexpected flush defect"),
  );
  const queue = worker();
  await queue.settled();
  expect(composerAttachmentUploadBlockReason(sendInput())).toBe(
    "Retry or remove the failed attachment",
  );
  // The server sweeps pending uploads nothing claims; a retry uploads again.
  expect(native.deleted).toEqual([]);
});

it("uploads draft attachments for threads whose ids contain colons", () => {
  const keys = [
    "environment-1:thread-1",
    "environment-1:thread:mcp:namespace:key:0",
    "environment-1:command-1:fork",
    "environment-1:thread-1~queued-edit~run:1",
  ];
  const requests = composerAttachmentUploadRequests({
    drafts: Object.fromEntries(keys.map((key) => [key, { attachments: [{ ...image, id: key }] }])),
    queuedMessagesByThreadKey: {},
    editingQueuedMessageIds: {},
    knownEnvironmentIds: [environmentId],
    connectedEnvironmentIds: new Set([environmentId]),
    operableEnvironmentIds: new Set([environmentId]),
    serverConfigs: new Map([[environmentId, config]]),
  });
  expect(requests.map((request) => [request.attachment.id, request.environmentId])).toEqual(
    keys.map((key) => [key, environmentId]),
  );
});

it("does not upload a disconnected colon environment's draft to its connected prefix", () => {
  const connected = EnvironmentId.make("a");
  const disconnected = EnvironmentId.make("a:vcs-status:b");
  const requests = composerAttachmentUploadRequests({
    drafts: { [`${disconnected}:thread-1`]: { attachments: [image] } },
    queuedMessagesByThreadKey: {},
    editingQueuedMessageIds: {},
    knownEnvironmentIds: [connected, disconnected],
    connectedEnvironmentIds: new Set([connected]),
    operableEnvironmentIds: new Set([connected]),
    serverConfigs: new Map([[connected, config]]),
  });
  expect(requests).toEqual([]);
});
