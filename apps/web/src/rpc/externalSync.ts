import { type EnvironmentUnaryRpcTag } from "@renaissancemind/client-runtime/rpc";
import { resolveAssetUrl } from "@renaissancemind/client-runtime/state/assets";
import { executeConnectedEnvironmentHttpRequest } from "@renaissancemind/client-runtime/state/environmentHttpAuth";
import {
  createEnvironmentCommand,
  createEnvironmentRpcCommand,
  runAtomCommand,
  type AtomCommand,
} from "@renaissancemind/client-runtime/state/runtime";
import { CommandId, WS_METHODS } from "@renaissancemind/contracts";
import * as Cause from "effect/Cause";
import { connectionAtomRuntime } from "~/connection/runtime";
import type {
  ExternalSyncBackendBridge,
  TemporaryCopyTransferInput,
} from "~/externalSync/externalSyncBridge";
import { randomUUID } from "~/lib/utils";
import { readPreparedConnection } from "~/state/session";
import { streamTemporaryCopy } from "./streamTemporaryCopy";
import { appAtomRegistry } from "./atomRegistry";

const rpc = <T extends EnvironmentUnaryRpcTag>(tag: T) =>
  createEnvironmentRpcCommand(connectionAtomRuntime, { tag, label: tag });
const fingerprint = rpc(WS_METHODS.filesystemFingerprint);
const openSynced = rpc(WS_METHODS.shellOpenSyncedFile);
const prepare = rpc(WS_METHODS.filesystemPrepareTemporaryCopy);
const openCopy = rpc(WS_METHODS.shellOpenTemporaryCopy);
export const externalSyncFilePermissions = {
  fingerprint: fingerprint.permissionAtom,
  openSyncedFile: openSynced.permissionAtom,
  prepareTemporaryCopy: prepare.permissionAtom,
};
const assetUrl = rpc(WS_METHODS.assetsCreateUrl);
const listRules = rpc(WS_METHODS.serverListExternalSyncRules);
const updateSettings = rpc(WS_METHODS.serverUpdateSettings);
const marker = rpc(WS_METHODS.projectsSyncMarker);
const mutate = rpc(WS_METHODS.projectsMutate);

async function run<W, A, E>(command: AtomCommand<W, A, E>, input: W, signal?: AbortSignal) {
  const result = await runAtomCommand(appAtomRegistry, command, input, {
    reportFailure: false,
    signal,
  });
  if (result._tag === "Failure") throw Cause.squash(result.cause);
  return result.value;
}

const uploadPart = createEnvironmentCommand(connectionAtomRuntime, {
  label: "filesystem.uploadTemporaryCopy",
  execute: (input: {
    copyId: string;
    offset: number;
    part: "more" | "final" | "abort";
    bytes: Uint8Array;
  }) => {
    const params = { copyId: input.copyId, offset: input.offset, part: input.part };
    return executeConnectedEnvironmentHttpRequest({
      group: "filesystem",
      method: "POST",
      timeoutMs: 60_000,
      requestInit: { redirect: "error" },
      url: (urls) => urls.uploadTemporaryCopy({ params }),
      request: ({ client, headers }) =>
        client.uploadTemporaryCopy({ params, headers, payload: input.bytes }),
    });
  },
});

async function transfer(input: TemporaryCopyTransferInput) {
  const { signal } = input;
  signal?.throwIfAborted();
  const signed = await run(
    assetUrl,
    {
      environmentId: input.remoteEnvironmentId,
      input: {
        resource: {
          _tag: "draft-workspace-file",
          cwd: input.workspaceRoot,
          path: input.remotePath,
          disposition: "attachment",
        },
      },
    },
    signal,
  );
  const source = readPreparedConnection(input.remoteEnvironmentId);
  const url = source && resolveAssetUrl(source.httpBaseUrl, signed.relativeUrl);
  if (!url) throw new Error("The source environment is disconnected.");
  const local = input.localEnvironmentId;
  const { copyId } = await run(prepare, {
    environmentId: local,
    input: {
      fileName: input.fileName,
      sizeBytes: input.sizeBytes,
      expectedSha256: input.expectedSha256,
    },
  });
  try {
    signal?.throwIfAborted();
    const response = await fetch(url, {
      signal: signal ?? null,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok || !response.body) throw new Error("The source file is unavailable.");
    await streamTemporaryCopy(response.body, input.sizeBytes, (part) =>
      run(uploadPart, { environmentId: local, input: { copyId, ...part } }, signal),
    );
    signal?.throwIfAborted();
    const opened = await run(
      openCopy,
      { environmentId: local, input: { copyId, actionId: input.actionId, editor: input.editor } },
      signal,
    );
    if (opened.status !== "opened")
      throw new Error(
        opened.status === "unsafe_executable"
          ? "This file cannot be launched."
          : "The temporary copy needs verification.",
      );
  } catch (cause) {
    await run(uploadPart, {
      environmentId: local,
      input: { copyId, offset: 0, part: "abort", bytes: new Uint8Array() },
    }).catch(() => undefined);
    throw cause;
  }
}

export const externalSyncRpcBridge: ExternalSyncBackendBridge = {
  fingerprint: (environmentId, input) => run(fingerprint, { environmentId, input }),
  openSyncedFile: (environmentId, input) => run(openSynced, { environmentId, input }),
  listExternalSyncRules: (environmentId) => run(listRules, { environmentId, input: {} }),
  updateExternalSyncRules: async (environmentId, mutation) => {
    await run(updateSettings, {
      environmentId,
      input: { patch: { externalSyncRulesMutation: mutation } },
    });
    return run(listRules, { environmentId, input: {} });
  },
  syncMarker: (environmentId, input) => run(marker, { environmentId, input }),
  updateProjectSyncPolicy: async ({ environmentId, projectId, change }) => {
    await run(mutate, {
      environmentId,
      input: {
        type: "project.update",
        commandId: CommandId.make(randomUUID()),
        projectId,
        externalSyncChange: change,
      },
    });
  },
  transferAndOpenTemporaryCopy: async (input) => {
    try {
      await transfer(input);
      return { status: "opened" };
    } catch (cause) {
      return { status: "failed", message: cause instanceof Error ? cause.message : String(cause) };
    }
  },
};
