import type {
  EnvironmentId,
  OpenClawAgentAvatar,
  ProjectId,
  ThreadId,
} from "@renaissancemind/contracts";

import { workspaceRoutesOf } from "../layout/workspace-overlay-routes";
import { isDraftThreadRoute } from "../threads/thread-route-state";

export type ShareDestinationChoice =
  | {
      readonly kind: "openclaw";
      readonly environmentId: EnvironmentId;
      readonly bindingId: string;
      readonly agentId: string;
      readonly sessionKey: string;
      readonly title: string;
      readonly avatar?: OpenClawAgentAvatar | undefined;
    }
  | {
      readonly kind: "room";
      readonly environmentId: EnvironmentId;
      readonly roomId: string;
      readonly title: string;
    }
  | {
      readonly kind: "thread";
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
      readonly title: string;
    }
  | {
      readonly kind: "project";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly title: string;
    };

export type ActiveWorkspaceShareTarget =
  | {
      readonly kind: "openclaw";
      readonly environmentId: EnvironmentId;
      readonly bindingId: string;
      readonly agentId: string;
      readonly sessionKey: string;
      readonly title?: string | undefined;
    }
  | {
      readonly kind: "room";
      readonly environmentId: EnvironmentId;
      readonly roomId: string;
      readonly title?: string | undefined;
    }
  | {
      readonly kind: "thread";
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
    };

interface RouteLike {
  readonly name: string;
  readonly params?: object | undefined;
}

/**
 * Inspects the workspace route sitting beneath any overlay sheets (including `ShareDestination`)
 * to offer a pinned "Current conversation" shortcut.
 */
export function resolveActiveWorkspaceShareTarget(
  routes: readonly RouteLike[],
): ActiveWorkspaceShareTarget | null {
  const { workspace } = workspaceRoutesOf(routes);
  const top = workspace.at(-1);
  if (!top) return null;

  if (top.name === "OpenClawWorkspace") {
    const params = top.params as Readonly<Record<string, unknown>> | undefined;
    if (!params || typeof params.environmentId !== "string") return null;
    if (params.view === "chat") {
      if (
        typeof params.bindingId !== "string" ||
        typeof params.agentId !== "string" ||
        typeof params.sessionKey !== "string"
      ) {
        return null;
      }
      return {
        kind: "openclaw",
        environmentId: params.environmentId as EnvironmentId,
        bindingId: params.bindingId,
        agentId: params.agentId,
        sessionKey: params.sessionKey,
        title: typeof params.title === "string" ? params.title : undefined,
      };
    }
    if (params.view === "room" && typeof params.roomId === "string") {
      return {
        kind: "room",
        environmentId: params.environmentId as EnvironmentId,
        roomId: params.roomId,
        title: typeof params.title === "string" ? params.title : undefined,
      };
    }
    return null;
  }

  if (top.name === "Thread" && !isDraftThreadRoute(top)) {
    const params = top.params as Readonly<Record<string, unknown>> | undefined;
    if (params && typeof params.environmentId === "string" && typeof params.threadId === "string") {
      return {
        kind: "thread",
        environmentId: params.environmentId as EnvironmentId,
        threadId: params.threadId as ThreadId,
      };
    }
  }

  return null;
}

export function shareDestinationKey(
  target: Pick<ShareDestinationChoice, "kind" | "environmentId"> &
    Partial<
      Pick<
        Extract<ShareDestinationChoice, { kind: "openclaw" }>,
        "bindingId" | "agentId" | "sessionKey"
      > &
        Pick<Extract<ShareDestinationChoice, { kind: "room" }>, "roomId"> &
        Pick<Extract<ShareDestinationChoice, { kind: "thread" }>, "threadId"> &
        Pick<Extract<ShareDestinationChoice, { kind: "project" }>, "projectId">
    >,
): string {
  switch (target.kind) {
    case "openclaw":
      return `openclaw:${target.environmentId}:${target.bindingId}:${target.agentId}:${target.sessionKey}`;
    case "room":
      return `room:${target.environmentId}:${target.roomId}`;
    case "thread":
      return `thread:${target.environmentId}:${target.threadId}`;
    case "project":
      return `project:${target.environmentId}:${target.projectId}`;
  }
}

export function matchesShareSearchQuery(
  query: string,
  fields: ReadonlyArray<string | null | undefined>,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const haystack = fields
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLowerCase();
  return normalized.split(/\s+/u).every((token) => haystack.includes(token));
}

export function mergeShareDraftText(existing: string, incoming: string): string {
  const trimmedIncoming = incoming.trim();
  if (!trimmedIncoming) return existing;
  if (!existing.trim()) return incoming;
  return `${existing.trimEnd()}\n\n${incoming}`;
}
