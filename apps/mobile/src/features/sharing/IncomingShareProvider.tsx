import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import {
  EnvironmentId,
  offersOpenClawBots,
  ProjectId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@renaissancemind/contracts";
import {
  clearSharedPayloads,
  getResolvedSharedPayloadsAsync,
  getSharedPayloads,
  type ResolvedSharePayload,
  type SharePayload,
} from "expo-sharing";
import { msg } from "gt-react-native";
import { AsyncResult, Atom } from "effect/reactivity";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { CommonActions, StackActions } from "@react-navigation/native";

import {
  buildIncomingShareDraft,
  isOwnedShareFileUri,
  selectIncomingShareAttachmentsForServer,
  type IncomingShareDestination,
  type IncomingShareDraft,
} from "./incoming-share-model";
import { createIncomingSharePayloadReader } from "./incoming-share-native";
import { IncomingShareInbox } from "./incoming-share-inbox";
import { persistComposerAttachmentFile } from "../../lib/composerImages";
import { subscribeAppActive } from "../../lib/appState";
import { coalescedRun } from "../../lib/coalescedRun";
import { rootNavigationRef } from "../../lib/rootNavigation";
import { selectWorkspaceDetail } from "../layout/workspace/workspace-detail-selection";
import {
  clearIncomingShareSuggestedTarget,
  readIncomingShareSuggestedTarget,
} from "../private-push/nativeBridge";
import { isDraftThreadRoute } from "../threads/thread-route-state";
import { makeIncomingShareImports } from "../threads/incomingShareImport";
import { liveNewTaskFlowKeys, newTaskFlowKey } from "../threads/new-task-flow-state";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentPresentations } from "../../state/presentation";
import { environmentProjects } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import {
  getComposerDraftSnapshot,
  mergeComposerDraftContent,
  scheduleUnusedComposerAttachmentCleanup,
  undoComposerDraftMerge,
} from "../../state/use-composer-drafts";
import { deliverIncomingShareToChoice } from "./deliverIncomingShare";
import {
  EMPTY_INCOMING_SHARE_PRESENTATION_STATE,
  transitionIncomingSharePresentation,
} from "./incoming-share-presentation";
import {
  loadIncomingShareDrafts,
  removeIncomingShareDraft,
  writeIncomingShareDraft,
} from "./incoming-share-storage";
import type { ShareDestinationChoice } from "./share-destination-model";
import {
  resolveSuggestedShareTarget,
  type LiveShareSuggestionCandidates,
} from "./share-suggestions";

function receiveSharingEnabled(): boolean {
  if (Platform.OS === "android") {
    return true;
  }
  if (Platform.OS !== "ios") {
    return false;
  }
  return (
    Constants.expoConfig?.extra?.iosSharingEnabled ??
    Constants.expoConfig?.extra?.iosPersonalTeamBuild !== true
  );
}

const getIncomingSharePayloads = createIncomingSharePayloadReader({
  platform: Platform.OS,
  readPayloads: getSharedPayloads,
});

async function resolvedPayloadsForFiles(): Promise<ReadonlyArray<ResolvedSharePayload>> {
  try {
    return await getResolvedSharedPayloadsAsync();
  } catch (error) {
    // Raw iOS copied file URLs remain usable; Android's File API can read content URIs when resolution fails.
    console.warn("[incoming-share] could not resolve shared file metadata", error);
    return [];
  }
}

async function incomingShareIdForPayloads(
  payloads: ReadonlyArray<SharePayload>,
  suggestedConversationId?: string | null,
): Promise<string> {
  const fingerprint = JSON.stringify({
    suggestedConversationId: suggestedConversationId ?? null,
    payloads: payloads.map((payload) => ({
      shareType: payload.shareType,
      mimeType: payload.mimeType ?? null,
      value: payload.value,
    })),
  });
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, fingerprint);
  return `share-${digest}`;
}

async function readBase64(uri: string): Promise<string> {
  const { File } = await import("expo-file-system");
  return new File(uri).base64();
}

async function readFileSize(uri: string): Promise<number | null> {
  const { File } = await import("expo-file-system");
  return new File(uri).size ?? null;
}

/** `persisted` marks a copy this app saved itself, which needs no ownership check. */
async function removeOwnedFile(uri: string, persisted = false): Promise<void> {
  if (!uri.startsWith("file:")) {
    return;
  }
  try {
    const { File, Paths } = await import("expo-file-system");
    // Delete only app-owned files; iOS open-in-place shares can reference the sender's original.
    const owned =
      persisted ||
      isOwnedShareFileUri(uri, {
        platform: Platform.OS,
        cacheUri: Paths.cache.uri,
        otherRootUris: [
          Paths.document.uri,
          ...Object.values(Paths.appleSharedContainers ?? {}).map((directory) => directory.uri),
        ],
      });
    if (!owned) {
      return;
    }
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    console.warn("[incoming-share] could not remove temporary shared file", error);
  }
}

async function removeReplayedPayloadFiles(payloads: ReadonlyArray<SharePayload>): Promise<void> {
  const uris = new Set<string>();
  for (const payload of payloads) {
    if (["image", "file", "audio", "video"].includes(payload.shareType)) {
      uris.add(payload.value);
    }
  }
  if (uris.size === 0) {
    return;
  }
  const resolvedPayloads = payloads.some((payload) =>
    ["file", "audio", "video"].includes(payload.shareType),
  )
    ? []
    : await resolvedPayloadsForFiles();
  for (const payload of resolvedPayloads) {
    if (["image", "file", "audio", "video"].includes(payload.shareType) && payload.contentUri) {
      uris.add(payload.contentUri);
    }
  }
  await Promise.all([...uris].map((uri) => removeOwnedFile(uri)));
}

// Share the queue across remounts so lifecycle notifications cannot ingest one handoff twice.
const incomingShareInbox = new IncomingShareInbox({
  loadDrafts: loadIncomingShareDrafts,
  writeDraft: writeIncomingShareDraft,
  removeDraft: removeIncomingShareDraft,
  getPayloads: getIncomingSharePayloads,
  clearPayloads: clearSharedPayloads,
  getSuggestedTarget: readIncomingShareSuggestedTarget,
  clearSuggestedTarget: clearIncomingShareSuggestedTarget,
  buildDraft: async ({ payloads, id, createdAt, suggestedConversationId }) => {
    const cleanupUris = new Set<string>();
    const persistedUris = new Set<string>();
    const hasGenericFilePayload = payloads.some((payload) =>
      ["file", "audio", "video"].includes(payload.shareType),
    );
    const resolvedPayloads =
      !hasGenericFilePayload && payloads.some((payload) => payload.shareType === "image")
        ? await resolvedPayloadsForFiles()
        : [];
    const draft = await buildIncomingShareDraft({
      payloads,
      resolvedPayloads,
      fileReader: {
        readBase64,
        persistFile: async (uri, name) => {
          const persistedUri = await persistComposerAttachmentFile(
            uri,
            name,
            PROVIDER_SEND_TURN_MAX_FILE_BYTES,
          );
          persistedUris.add(persistedUri);
          return persistedUri;
        },
        readSize: readFileSize,
        removeOwnedFile: (uri) => {
          cleanupUris.add(uri);
        },
      },
      id,
      createdAt,
      suggestedConversationId,
    });
    return {
      draft,
      cleanup: async () => {
        await Promise.all(
          [...cleanupUris].map((uri) => removeOwnedFile(uri, persistedUris.has(uri))),
        );
      },
      rollback: async () => {
        await Promise.all([...persistedUris].map((uri) => removeOwnedFile(uri, true)));
      },
    };
  },
  cleanupReplayedPayloads: removeReplayedPayloadFiles,
  idForPayloads: incomingShareIdForPayloads,
  now: () => new Date().toISOString(),
  onClearError: (error) => {
    console.warn("[incoming-share] could not acknowledge native payload", error);
  },
  onCleanupError: (error) => {
    console.warn("[incoming-share] could not remove temporary shared file", error);
  },
});

interface IncomingShareSnapshot {
  readonly drafts: ReadonlyArray<IncomingShareDraft>;
  readonly isLoading: boolean;
}

let snapshot: IncomingShareSnapshot = { drafts: [], isLoading: true };
const snapshotListeners = new Set<() => void>();
let presentation = EMPTY_INCOMING_SHARE_PRESENTATION_STATE;

// A share that arrives while a new-task draft is on screen goes into that draft, by its flow key.
const handedSharesAtom = Atom.make<Readonly<Record<string, string>>>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:incoming-share-handed"),
);

/** The share handed to the open draft of `flowKey`, if any. */
export const handedShareIdAtom = Atom.family((flowKey: string) =>
  Atom.make((get) => get(handedSharesAtom)[flowKey] ?? null).pipe(
    Atom.withLabel("mobile:incoming-share-handed:flow"),
  ),
);

export const noHandedShareIdAtom = Atom.make<string | null>(null).pipe(
  Atom.withLabel("mobile:incoming-share-handed:none"),
);

function isPendingShare(shareId: string | undefined): boolean {
  return shareId !== undefined && snapshot.drafts.some((draft) => draft.id === shareId);
}

/** Hands the oldest pending share to the draft on screen once that draft's own imports finished. */
function handPendingShareToOpenDraft(route: { readonly key: string; readonly params?: object }) {
  const pendingShareId = snapshot.drafts[0]?.id;
  const flowKey = newTaskFlowKey(route);
  if (pendingShareId === undefined || flowKey === undefined) return;
  const draft = (route.params as { draft?: { incomingShareId?: string | string[] } }).draft;
  const routeShareId = Array.isArray(draft?.incomingShareId)
    ? draft.incomingShareId[0]
    : draft?.incomingShareId;
  const handed = appAtomRegistry.get(handedSharesAtom);
  if (isPendingShare(routeShareId) || isPendingShare(handed[flowKey])) return;
  if (Object.values(handed).includes(pendingShareId)) return;
  appAtomRegistry.set(handedSharesAtom, { ...handed, [flowKey]: pendingShareId });
}

function publish(drafts: ReadonlyArray<IncomingShareDraft>) {
  snapshot = { drafts, isLoading: false };
  for (const listener of snapshotListeners) listener();
  presentPendingIncomingShare();
}

function subscribeIncomingShares(onChange: () => void) {
  snapshotListeners.add(onChange);
  return () => {
    snapshotListeners.delete(onChange);
  };
}

function getIncomingShareSnapshot() {
  return snapshot;
}

function reportRefreshFailure(cause: unknown) {
  console.warn(
    "[incoming-share] refresh failed",
    cause,
    cause instanceof Error ? cause.cause : null,
  );
  const error =
    cause instanceof Error ? cause : new Error(m(msg("Could not import shared content.")));
  Dialog.alert(m(msg("Could not import shared content")), error.message, [
    { text: m(msg("Dismiss")), style: "cancel" },
    { text: m(msg("Retry")), onPress: () => void refreshIncomingShares() },
  ]);
}

// A resume while a refresh runs may carry a native handoff that refresh already
// passed, so it queues one more refresh instead of joining the running one.
const refreshIncomingShares = coalescedRun(async () => {
  const enabled = receiveSharingEnabled();
  try {
    publish(await incomingShareInbox.refresh({ ingestNative: enabled }));
  } catch (cause) {
    const persisted = await incomingShareInbox.refresh({ ingestNative: false }).catch(() => null);
    publish(persisted ?? snapshot.drafts);
    reportRefreshFailure(cause);
  }
});

const resolvingSuggestedShareIds = new Set<string>();

function isSharePresentationRoute(route: {
  readonly name: string;
  readonly params?: object | undefined;
}): boolean {
  if (route.name === "ShareDestination") return true;
  if (route.name === "NewTaskProject") {
    const params = route.params as { incomingShareId?: string | string[] } | undefined;
    const id = Array.isArray(params?.incomingShareId)
      ? params.incomingShareId[0]
      : params?.incomingShareId;
    return isPendingShare(id);
  }
  if (isDraftThreadRoute(route)) {
    const draft = (route.params as { draft?: { incomingShareId?: string | string[] } } | undefined)
      ?.draft;
    const id = Array.isArray(draft?.incomingShareId)
      ? draft.incomingShareId[0]
      : draft?.incomingShareId;
    return isPendingShare(id);
  }
  return false;
}

function collectLiveShareSuggestionCandidates(): LiveShareSuggestionCandidates {
  const openClawAgents: Array<{
    readonly environmentId: string;
    readonly bindingId: string;
    readonly agentId: string;
    readonly sessionKey: string;
    readonly title: string;
  }> = [];
  const rooms: Array<{
    readonly environmentId: string;
    readonly roomId: string;
    readonly title: string;
  }> = [];
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  for (const environmentId of presentations.keys()) {
    const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
    if (offersOpenClawBots(config)) {
      const dirResult = appAtomRegistry.get(
        serverEnvironment.openClawDirectory({ environmentId, input: {} }),
      );
      if (AsyncResult.isSuccess(dirResult) && dirResult.value.bindingId) {
        const bindingId = dirResult.value.bindingId;
        for (const agent of openClawDirectoryRows(dirResult.value.agents, "")) {
          openClawAgents.push({
            environmentId,
            bindingId,
            agentId: agent.agentId,
            sessionKey: agent.sessionKey,
            title: agent.label,
          });
        }
      }
      if (config?.openClawCollaboration) {
        const roomResult = appAtomRegistry.get(
          serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
        );
        if (AsyncResult.isSuccess(roomResult)) {
          for (const room of roomResult.value.rooms) {
            if (!room.archived) {
              rooms.push({ environmentId, roomId: room.id, title: room.title });
            }
          }
        }
      }
    }
  }
  const projects = appAtomRegistry.get(environmentProjects.projectsAtom).map((project) => ({
    environmentId: project.environmentId,
    projectId: project.id,
  }));
  return { openClawAgents, rooms, projects };
}

function openShareDestinationSheet(shareId: string): void {
  if (!rootNavigationRef.isReady()) return;
  const state = rootNavigationRef.getRootState();
  const top = state?.routes[state.index];
  if (top?.name === "ShareDestination") return;
  rootNavigationRef.dispatch(StackActions.push("ShareDestination", { incomingShareId: shareId }));
}

async function resolveAndDeliverSuggestedShare(draft: IncomingShareDraft): Promise<void> {
  if (!draft.suggestedConversationId || resolvingSuggestedShareIds.has(draft.id)) return;
  resolvingSuggestedShareIds.add(draft.id);
  try {
    const resolved = await resolveSuggestedShareTarget(
      draft.suggestedConversationId,
      collectLiveShareSuggestionCandidates(),
    );
    const live = snapshot.drafts.find((item) => item.id === draft.id);
    if (!live) return;
    if (!resolved) {
      openShareDestinationSheet(live.id);
      return;
    }
    const choice: ShareDestinationChoice =
      resolved.kind === "openclaw"
        ? {
            kind: "openclaw",
            environmentId: EnvironmentId.make(resolved.environmentId),
            bindingId: resolved.bindingId,
            agentId: resolved.agentId,
            sessionKey: resolved.sessionKey,
            title: resolved.title,
          }
        : resolved.kind === "room"
          ? {
              kind: "room",
              environmentId: EnvironmentId.make(resolved.environmentId),
              roomId: resolved.roomId,
              title: resolved.title,
            }
          : {
              kind: "project",
              environmentId: EnvironmentId.make(resolved.environmentId),
              projectId: ProjectId.make(resolved.projectId),
              title: "",
            };
    await deliverIncomingShareToChoice(live, choice, { consumeShare });
  } catch (error) {
    console.warn("[incoming-share] could not route suggested target", error);
    if (snapshot.drafts.some((item) => item.id === draft.id)) {
      openShareDestinationSheet(draft.id);
    }
  } finally {
    resolvingSuggestedShareIds.delete(draft.id);
  }
}

/**
 * Opens the oldest pending share in the unified destination sheet (or routes directly
 * when the user tapped a donated iOS Share Sheet suggestion or has a reserved draft).
 */
export function presentPendingIncomingShare(): void {
  if (!rootNavigationRef.isReady()) return;
  const state = rootNavigationRef.getRootState();
  if (!state) return;
  const route = state.routes[state.index];
  if (route && isDraftThreadRoute(route) && isSharePresentationRoute(route)) {
    handPendingShareToOpenDraft(route);
  }
  const transition = transitionIncomingSharePresentation(presentation, {
    isShareSheetPresented: route ? isSharePresentationRoute(route) : false,
    pendingShareId: snapshot.drafts[0]?.id ?? null,
  });
  presentation = transition.state;
  if (!transition.shareIdToPresent) return;
  const draft = snapshot.drafts.find((item) => item.id === transition.shareIdToPresent);
  if (!draft) return;

  if (draft.destination) {
    rootNavigationRef.dispatch(
      selectWorkspaceDetail({
        name: "Thread",
        params: {
          draft: {
            environmentId: draft.destination.environmentId,
            projectId: draft.destination.projectId,
            incomingShareId: draft.id,
          },
        },
      }),
    );
    return;
  }

  if (draft.suggestedConversationId) {
    void resolveAndDeliverSuggestedShare(draft);
    return;
  }

  openShareDestinationSheet(draft.id);
}

/** App-lifetime: loads the inbox and re-ingests native handoffs on every resume. */
export function startIncomingShareInbox(): () => void {
  void refreshIncomingShares();
  return receiveSharingEnabled()
    ? subscribeAppActive(() => void refreshIncomingShares())
    : () => {};
}

async function consumeShare(shareId: string) {
  publish(await incomingShareInbox.consume(shareId));
}

export async function deliverIncomingShare(
  shareId: string,
  choice: ShareDestinationChoice,
): Promise<void> {
  const share = snapshot.drafts.find((draft) => draft.id === shareId);
  if (!share) {
    throw new Error(m(msg("The shared content is no longer available.")));
  }
  await deliverIncomingShareToChoice(share, choice, { consumeShare });
}

export async function discardIncomingShare(shareId: string): Promise<void> {
  const share = snapshot.drafts.find((draft) => draft.id === shareId);
  await consumeShare(shareId);
  if (share && share.attachments.length > 0) {
    scheduleUnusedComposerAttachmentCleanup(share.attachments);
  }
}

async function reserveShare(shareId: string, destination: IncomingShareDestination) {
  publish(await incomingShareInbox.reserve(shareId, destination));
}

async function releaseShareReservation(
  shareId: string,
  expectedDestination: IncomingShareDestination,
) {
  publish(await incomingShareInbox.releaseReservation(shareId, expectedDestination));
}

/** Moves shares into new-task drafts; see makeIncomingShareImports. */
export const incomingShareImports = makeIncomingShareImports({
  registry: appAtomRegistry,
  getShare: (shareId) => snapshot.drafts.find((draft) => draft.id === shareId) ?? null,
  reserve: reserveShare,
  release: releaseShareReservation,
  consume: consumeShare,
  readDraft: getComposerDraftSnapshot,
  undoMerge: undoComposerDraftMerge,
  mergeIntoDraft: mergeComposerDraftContent,
  selectAttachments: (share, environmentId) =>
    selectIncomingShareAttachmentsForServer({
      attachments: share.attachments,
      serverConfig: appAtomRegistry.get(
        serverEnvironment.configValueAtom(EnvironmentId.make(environmentId)),
      ),
    }),
  releaseUnusedAttachments: scheduleUnusedComposerAttachmentCleanup,
  onWarnings: (warnings) => {
    Dialog.alert(m(msg("Some shared content was skipped")), warnings.join("\n"));
  },
  onImportFailure: (target, error) => {
    Dialog.alert(
      m(msg("Could not import shared content")),
      error instanceof Error
        ? (errorDisplayMessage(error, m) ?? error.message)
        : m(msg("The shared content could not be saved.")),
      [
        {
          text: m(msg("Cancel import")),
          style: "cancel",
          onPress: () => void incomingShareImports.cancel(target),
        },
        { text: m(msg("Retry")), onPress: () => incomingShareImports.retry(target) },
      ],
      { cancelable: false },
    );
  },
  onCancelFailure: (target, error) => {
    Dialog.alert(
      m(msg("Could not cancel import")),
      error instanceof Error
        ? (errorDisplayMessage(error, m) ?? error.message)
        : m(msg("The shared content could not be restored safely.")),
      [
        { text: m(msg("Retry import")), onPress: () => incomingShareImports.retry(target) },
        { text: m(msg("Retry cancel")), onPress: () => void incomingShareImports.cancel(target) },
      ],
      { cancelable: false },
    );
  },
  leave: (target) => {
    rootNavigationRef.dispatch({
      ...CommonActions.goBack(),
      source: target.routeKey,
      target: rootNavigationRef.getRootState()?.key,
    });
  },
});

/** Abandons the share imports of draft routes that left the stack. */
export function pruneIncomingShareImports(state: Parameters<typeof liveNewTaskFlowKeys>[0]) {
  const live = liveNewTaskFlowKeys(state);
  void incomingShareImports.prune(live);
  const handed = appAtomRegistry.get(handedSharesAtom);
  if (Object.keys(handed).some((flowKey) => !live.has(flowKey))) {
    appAtomRegistry.set(
      handedSharesAtom,
      Object.fromEntries(Object.entries(handed).filter(([flowKey]) => live.has(flowKey))),
    );
  }
}

export function useIncomingShare() {
  const { drafts, isLoading } = useSyncExternalStore(
    subscribeIncomingShares,
    getIncomingShareSnapshot,
  );
  return {
    pendingShare: drafts[0] ?? null,
    isLoading,
    getShare: (shareId: string) => drafts.find((draft) => draft.id === shareId) ?? null,
    releaseShareReservation,
  };
}
