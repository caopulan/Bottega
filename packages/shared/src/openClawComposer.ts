import {
  openClawAllows,
  type ComposerContextRecord,
  type EnvironmentId,
  type OpenClawContextRecord,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import {
  collectComposerContextReferences,
  replaceComposerContextReferences,
  sanitizeComposerContextLabel,
  toKindScopedComposerContextId,
} from "./composerContextReferences.ts";

export type OpenClawComposerRecord = OpenClawContextRecord;

export type OpenClawComposerTarget = OpenClawContextRecord;

export interface OpenClawComposerDirectorySource {
  readonly environmentId: EnvironmentId;
  readonly directory: typeof OpenClawDirectory.Type | null | undefined;
  readonly resolving?: boolean | undefined;
  readonly canSend?: boolean | undefined;
  readonly roomState?: "ready" | "missing" | "offline" | "unsupported" | undefined;
  readonly roomUploads?: boolean | undefined;
}

export function openClawComposerRecord(input: {
  readonly label: string;
  readonly environmentId?: EnvironmentId;
  readonly bindingId: string;
  readonly agentId: string;
  readonly memberId?: string;
}): OpenClawComposerRecord {
  const identity = input.memberId
    ? `member:${input.memberId}`
    : JSON.stringify([input.environmentId, input.bindingId, input.agentId]);
  return {
    version: 1,
    kind: "openclaw",
    contextId: toKindScopedComposerContextId("openclaw", identity),
    label: sanitizeComposerContextLabel(input.label, "openclaw"),
    ...(input.environmentId ? { environmentId: input.environmentId } : {}),
    bindingId: input.bindingId,
    agentId: input.agentId,
    ...(input.memberId ? { memberId: input.memberId } : {}),
  };
}

export function openClawComposerTargets(
  text: string,
  records: readonly ComposerContextRecord[],
): OpenClawComposerTarget[] {
  const byId = new Map(records.map((record) => [record.contextId, record]));
  const seen = new Set<string>();
  const targets: OpenClawComposerTarget[] = [];
  for (const reference of collectComposerContextReferences(text)) {
    if (reference.kind !== "openclaw") continue;
    const record = byId.get(reference.contextId);
    if (record?.kind !== "openclaw" || "payload" in record || seen.has(reference.contextId)) {
      continue;
    }
    seen.add(reference.contextId);
    targets.push(record);
  }
  return targets;
}

export function openClawComposerText(text: string): string {
  return replaceComposerContextReferences(text, (reference) => {
    if (reference.kind !== "openclaw") return reference.source;
    const separator = /^[\p{L}\p{N}\p{M}_@[]/u.test(text.slice(reference.end)) ? " " : "";
    return `@${reference.label}${separator}`;
  });
}

export function hasOpenClawComposerReferences(text: string): boolean {
  return collectComposerContextReferences(text).some((reference) => reference.kind === "openclaw");
}

function normalizeDirectorySources(
  environmentId: EnvironmentId,
  directoryOrSources:
    | typeof OpenClawDirectory.Type
    | ReadonlyArray<OpenClawComposerDirectorySource>
    | null
    | undefined,
): ReadonlyArray<OpenClawComposerDirectorySource> {
  if (Array.isArray(directoryOrSources)) {
    return directoryOrSources;
  }
  return [
    {
      environmentId,
      directory: directoryOrSources as typeof OpenClawDirectory.Type | null | undefined,
    },
  ];
}

export function openClawDirectoryComposerRecords(
  text: string,
  environmentId: EnvironmentId,
  directoryOrSources:
    | typeof OpenClawDirectory.Type
    | ReadonlyArray<OpenClawComposerDirectorySource>
    | null
    | undefined,
): OpenClawComposerRecord[] {
  const references = new Map(
    collectComposerContextReferences(text)
      .filter((reference) => reference.kind === "openclaw")
      .map((reference) => [reference.contextId, reference.label]),
  );
  if (references.size === 0) return [];
  const records: OpenClawComposerRecord[] = [];
  for (const source of normalizeDirectorySources(environmentId, directoryOrSources)) {
    const directory = source.directory;
    if (!directory || directory.state !== "ready" || !directory.bindingId) continue;
    const bindingId = directory.bindingId;
    for (const agent of directory.agents) {
      const record = openClawComposerRecord({
        label: agent.name,
        environmentId: source.environmentId,
        bindingId,
        agentId: agent.id,
      });
      const label = references.get(record.contextId);
      if (label !== undefined) {
        records.push({ ...record, label });
      }
    }
  }
  return records;
}

export function openClawComposerRoute(
  text: string,
  environmentId: EnvironmentId,
  directoryOrSources:
    | typeof OpenClawDirectory.Type
    | ReadonlyArray<OpenClawComposerDirectorySource>
    | null
    | undefined,
) {
  const referenced = new Set(
    collectComposerContextReferences(text)
      .filter((reference) => reference.kind === "openclaw")
      .map((reference) => reference.contextId),
  );
  if (referenced.size === 0) return { kind: "coding" as const };
  const targets = openClawComposerTargets(
    text,
    openClawDirectoryComposerRecords(text, environmentId, directoryOrSources),
  );
  if (targets.length !== referenced.size) return { kind: "unavailable" as const };
  return { kind: "bots" as const, targets, text: openClawComposerText(text).trim() };
}

export function resolveOpenClawComposerSources(
  text: string,
  environmentId: EnvironmentId,
  sources: ReadonlyArray<OpenClawComposerDirectorySource>,
) {
  const records = openClawDirectoryComposerRecords(text, environmentId, sources);
  const route = openClawComposerRoute(text, environmentId, sources);
  if (route.kind === "coding") {
    return {
      records,
      route,
      resolving: false,
      canSend: false,
      roomState: undefined,
      roomUploads: false,
    };
  }
  if (route.kind === "unavailable") {
    return {
      records,
      route,
      resolving: sources.some((source) => source.resolving === true),
      canSend: false,
      roomState: undefined,
      roomUploads: false,
    };
  }
  const byEnvironment = new Map(sources.map((source) => [source.environmentId, source]));
  const targetEnvIds = [
    ...new Set(route.targets.map((target) => target.environmentId ?? environmentId)),
  ];
  const targetSources = targetEnvIds.flatMap((id) => {
    const found = byEnvironment.get(id);
    return found ? [found] : [];
  });
  const resolving = targetSources.some((source) => source.resolving === true);
  const canSend =
    targetSources.length === targetEnvIds.length &&
    targetSources.every(
      (source) => source.canSend ?? openClawAllows(source.directory?.scopes ?? [], "chat"),
    );
  const nonReadyState = targetSources
    .map((source) => source.roomState)
    .find((state) => state !== "ready");
  const roomState =
    targetSources.length === targetEnvIds.length && nonReadyState === undefined
      ? ("ready" as const)
      : nonReadyState;
  const roomUploads =
    targetSources.length === targetEnvIds.length &&
    targetSources.every((source) => source.roomUploads === true);
  return {
    records,
    route,
    resolving,
    canSend,
    roomState,
    roomUploads,
  };
}

export interface ProjectBotDispatchContext {
  readonly persistedThread: boolean;
  readonly writable: boolean;
  readonly online: boolean;
  readonly resolving: boolean;
  readonly editing: boolean;
  readonly attachmentCount: number;
  readonly canSend: boolean;
  readonly canCreateRoom: boolean;
  readonly roomState: "ready" | "missing" | "offline" | "unsupported" | undefined;
  readonly directUploads: boolean;
  readonly roomUploads: boolean;
}

export function projectBotDispatchBlock(
  route: ReturnType<typeof openClawComposerRoute>,
  context: ProjectBotDispatchContext,
) {
  if (route.kind === "coding") return null;
  if (!context.persistedThread) return "thread";
  if (!context.online) return "offline";
  if (!context.writable) return "readOnly";
  if (context.editing) return "editing";
  if (context.resolving) return "loading";
  if (route.kind === "unavailable") return "unavailable";
  if (!context.canSend) return "readOnly";
  if (!context.canCreateRoom || context.roomState !== "ready") return "room";
  if (context.attachmentCount && !context.roomUploads) return "attachments";
  return null;
}

export function projectBotDraftSignature(text: string, attachments: readonly { id: string }[]) {
  return JSON.stringify([text, attachments.map((file) => file.id)]);
}
