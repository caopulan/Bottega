import type { OpenClawAgentAvatar } from "@renaissancemind/contracts";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

import {
  deleteNativeShareSuggestion,
  donateNativeShareSuggestion,
} from "../private-push/nativeBridge";

export type SuggestedShareTarget =
  | {
      readonly kind: "openclaw";
      readonly environmentId: string;
      readonly bindingId: string;
      readonly agentId: string;
      readonly sessionKey: string;
      readonly title: string;
    }
  | {
      readonly kind: "room";
      readonly environmentId: string;
      readonly roomId: string;
      readonly title: string;
    }
  | {
      readonly kind: "project";
      readonly environmentId: string;
      readonly projectId: string;
    };

interface PersistedSuggestionEntry {
  readonly target: SuggestedShareTarget;
  readonly updatedAt: number;
}

type SuggestionRegistry = Record<string, PersistedSuggestionEntry>;

const REGISTRY_FILE_NAME = "incoming-share-suggestions.json";
const MAX_PERSISTED_SUGGESTIONS = 64;
const PASSIVE_DONATION_COOLDOWN_MS = 10 * 60 * 1_000;

let cachedRegistry: SuggestionRegistry | null = null;
const lastPassiveDonationAt = new Map<string, number>();

export function isIosShareSuggestionsEnabled(): boolean {
  if (Platform.OS !== "ios") return false;
  return (
    Constants.expoConfig?.extra?.iosSharingEnabled ??
    Constants.expoConfig?.extra?.iosPersonalTeamBuild !== true
  );
}

export function base64ToBase64Url(base64: string): string {
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

async function sha256Base64Url(input: string): Promise<string> {
  const base64 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return base64ToBase64Url(base64);
}

/** Matches `BotMainMessage.ts` so push notifications and share suggestions share one Siri contact. */
export function openClawBotSuggestionId(
  environmentId: string,
  bindingId: string,
  agentId: string,
): Promise<string> {
  return sha256Base64Url(JSON.stringify([environmentId, "openclaw", bindingId, agentId]));
}

export function collaborationRoomSuggestionId(
  environmentId: string,
  roomId: string,
): Promise<string> {
  return sha256Base64Url(JSON.stringify([environmentId, "room", roomId]));
}

/** Matches `PrivatePushService.ts` so project alert threads resolve to a new task in that project. */
export function projectSuggestionId(environmentId: string, projectId: string): Promise<string> {
  return sha256Base64Url(`${environmentId}\0project\0${projectId}`);
}

function isSuggestedShareTarget(value: unknown): value is SuggestedShareTarget {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "openclaw") {
    return (
      typeof candidate.environmentId === "string" &&
      typeof candidate.bindingId === "string" &&
      typeof candidate.agentId === "string" &&
      typeof candidate.sessionKey === "string" &&
      typeof candidate.title === "string"
    );
  }
  if (candidate.kind === "room") {
    return (
      typeof candidate.environmentId === "string" &&
      typeof candidate.roomId === "string" &&
      typeof candidate.title === "string"
    );
  }
  if (candidate.kind === "project") {
    return typeof candidate.environmentId === "string" && typeof candidate.projectId === "string";
  }
  return false;
}

async function getRegistryFile() {
  const { File, Paths } = await import("expo-file-system");
  return new File(Paths.document, REGISTRY_FILE_NAME);
}

async function loadRegistry(): Promise<SuggestionRegistry> {
  if (cachedRegistry) return cachedRegistry;
  try {
    const file = await getRegistryFile();
    if (!file.exists) {
      cachedRegistry = {};
      return cachedRegistry;
    }
    const raw = JSON.parse(await file.text()) as unknown;
    const valid: SuggestionRegistry = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (
          entry &&
          typeof entry === "object" &&
          isSuggestedShareTarget((entry as { target?: unknown }).target) &&
          typeof (entry as { updatedAt?: unknown }).updatedAt === "number"
        ) {
          valid[key] = entry as PersistedSuggestionEntry;
        }
      }
    }
    cachedRegistry = valid;
    return valid;
  } catch {
    cachedRegistry = {};
    return cachedRegistry;
  }
}

async function persistRegistry(registry: SuggestionRegistry): Promise<void> {
  const entries = Object.entries(registry)
    .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_PERSISTED_SUGGESTIONS);
  const trimmed = Object.fromEntries(entries);
  cachedRegistry = trimmed;
  try {
    const file = await getRegistryFile();
    file.create({ intermediates: true, overwrite: true });
    await file.write(JSON.stringify(trimmed));
  } catch {
    // Persisting share suggestions is best-effort.
  }
}

export async function recordShareSuggestionTarget(
  conversationId: string,
  target: SuggestedShareTarget,
  now = Date.now(),
): Promise<void> {
  const current = await loadRegistry();
  await persistRegistry({
    ...current,
    [conversationId]: { target, updatedAt: now },
  });
}

export async function getRecentShareSuggestionTargets(): Promise<
  ReadonlyArray<{
    readonly conversationId: string;
    readonly target: SuggestedShareTarget;
    readonly updatedAt: number;
  }>
> {
  const registry = await loadRegistry();
  return Object.entries(registry)
    .map(([conversationId, entry]) => ({
      conversationId,
      target: entry.target,
      updatedAt: entry.updatedAt,
    }))
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

export async function donateOpenClawBotShareSuggestion(input: {
  readonly environmentId: string;
  readonly bindingId: string;
  readonly agentId: string;
  readonly sessionKey: string;
  readonly title: string;
  readonly avatar?: OpenClawAgentAvatar | undefined;
  readonly passive?: boolean;
}): Promise<void> {
  const conversationId = await openClawBotSuggestionId(
    input.environmentId,
    input.bindingId,
    input.agentId,
  );
  if (!input.passive) {
    await recordShareSuggestionTarget(conversationId, {
      kind: "openclaw",
      environmentId: input.environmentId,
      bindingId: input.bindingId,
      agentId: input.agentId,
      sessionKey: input.sessionKey,
      title: input.title,
    });
  } else {
    const current = await loadRegistry();
    if (!current[conversationId]) {
      await persistRegistry({
        ...current,
        [conversationId]: {
          target: {
            kind: "openclaw",
            environmentId: input.environmentId,
            bindingId: input.bindingId,
            agentId: input.agentId,
            sessionKey: input.sessionKey,
            title: input.title,
          },
          updatedAt: 0,
        },
      });
    }
  }
  if (!isIosShareSuggestionsEnabled()) return;
  const now = Date.now();
  if (input.passive) {
    const previous = lastPassiveDonationAt.get(conversationId) ?? 0;
    if (now - previous < PASSIVE_DONATION_COOLDOWN_MS) return;
    lastPassiveDonationAt.set(conversationId, now);
  }
  await donateNativeShareSuggestion({
    conversationId,
    displayName: input.title,
    isGroup: false,
    environmentId: input.environmentId,
    bindingId: input.bindingId,
    agentId: input.agentId,
    avatarText: input.avatar?.kind === "text" ? input.avatar.text : null,
  });
}

export async function donateCollaborationRoomShareSuggestion(input: {
  readonly environmentId: string;
  readonly roomId: string;
  readonly title: string;
  readonly passive?: boolean;
}): Promise<void> {
  const conversationId = await collaborationRoomSuggestionId(input.environmentId, input.roomId);
  if (!input.passive) {
    await recordShareSuggestionTarget(conversationId, {
      kind: "room",
      environmentId: input.environmentId,
      roomId: input.roomId,
      title: input.title,
    });
  } else {
    const current = await loadRegistry();
    if (!current[conversationId]) {
      await persistRegistry({
        ...current,
        [conversationId]: {
          target: {
            kind: "room",
            environmentId: input.environmentId,
            roomId: input.roomId,
            title: input.title,
          },
          updatedAt: 0,
        },
      });
    }
  }
  if (!isIosShareSuggestionsEnabled()) return;
  const now = Date.now();
  if (input.passive) {
    const previous = lastPassiveDonationAt.get(conversationId) ?? 0;
    if (now - previous < PASSIVE_DONATION_COOLDOWN_MS) return;
    lastPassiveDonationAt.set(conversationId, now);
  }
  await donateNativeShareSuggestion({
    conversationId,
    displayName: input.title,
    isGroup: true,
  });
}

export async function forgetCollaborationRoomShareSuggestion(
  environmentId: string,
  roomId: string,
): Promise<void> {
  const conversationId = await collaborationRoomSuggestionId(environmentId, roomId);
  const current = await loadRegistry();
  if (conversationId in current) {
    const { [conversationId]: _removed, ...rest } = current;
    await persistRegistry(rest);
  }
  if (isIosShareSuggestionsEnabled()) {
    await deleteNativeShareSuggestion(conversationId);
  }
}

export interface LiveShareSuggestionCandidates {
  readonly openClawAgents?: ReadonlyArray<{
    readonly environmentId: string;
    readonly bindingId: string;
    readonly agentId: string;
    readonly sessionKey: string;
    readonly title: string;
  }>;
  readonly rooms?: ReadonlyArray<{
    readonly environmentId: string;
    readonly roomId: string;
    readonly title: string;
  }>;
  readonly projects?: ReadonlyArray<{
    readonly environmentId: string;
    readonly projectId: string;
  }>;
}

export async function resolveSuggestedShareTarget(
  conversationId: string,
  live: LiveShareSuggestionCandidates = {},
): Promise<SuggestedShareTarget | null> {
  const trimmed = conversationId.trim();
  if (!trimmed) return null;

  for (const agent of live.openClawAgents ?? []) {
    if (
      (await openClawBotSuggestionId(agent.environmentId, agent.bindingId, agent.agentId)) ===
      trimmed
    ) {
      return { kind: "openclaw", ...agent };
    }
  }

  for (const room of live.rooms ?? []) {
    if ((await collaborationRoomSuggestionId(room.environmentId, room.roomId)) === trimmed) {
      return { kind: "room", ...room };
    }
  }

  for (const project of live.projects ?? []) {
    if ((await projectSuggestionId(project.environmentId, project.projectId)) === trimmed) {
      return { kind: "project", ...project };
    }
  }

  const persisted = (await loadRegistry())[trimmed];
  return persisted?.target ?? null;
}

export function resetShareSuggestionCacheForTest(): void {
  cachedRegistry = null;
  lastPassiveDonationAt.clear();
}
