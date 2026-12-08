import {
  PrivateBotNotificationData,
  PrivateAlertNotificationData,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";

const isBotNotification = Schema.is(PrivateBotNotificationData);
const isPrivateAlert = Schema.is(PrivateAlertNotificationData);

function dataFromNotificationResponse(response: unknown): Record<string, unknown> | null {
  if (typeof response !== "object" || response === null) {
    return null;
  }
  const notification = (response as { readonly notification?: unknown }).notification;
  if (typeof notification !== "object" || notification === null) {
    return null;
  }
  const request = (notification as { readonly request?: unknown }).request;
  if (typeof request !== "object" || request === null) {
    return null;
  }
  const content = (request as { readonly content?: unknown }).content;
  if (typeof content !== "object" || content === null) {
    return null;
  }
  const data = (content as { readonly data?: unknown }).data;
  return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
}

function identifierFromNotificationResponse(response: unknown): string | null {
  if (typeof response !== "object" || response === null) {
    return null;
  }
  const notification = (response as { readonly notification?: unknown }).notification;
  if (typeof notification !== "object" || notification === null) {
    return null;
  }
  const request = (notification as { readonly request?: unknown }).request;
  if (typeof request !== "object" || request === null) {
    return null;
  }
  const identifier = (request as { readonly identifier?: unknown }).identifier;
  return typeof identifier === "string" ? identifier : null;
}

function encodeThreadDeepLink(input: {
  readonly environmentId: string;
  readonly threadId: string;
}): string | null {
  if (
    [input.environmentId, input.threadId].some(
      (segment) => !segment.trim() || segment === "." || segment === "..",
    )
  )
    return null;
  try {
    return `/threads/${encodeURIComponent(input.environmentId)}/${encodeURIComponent(input.threadId)}`;
  } catch {
    return null;
  }
}

function normalizeThreadDeepLink(value: string): string | null {
  if (
    value.trim() !== value ||
    value.startsWith("//") ||
    value.includes("?") ||
    value.includes("#")
  ) {
    return null;
  }

  const parts = value.split("/");
  if (parts.length === 5 && parts[0] === "" && parts[1] === "bots") {
    try {
      const segments = parts.slice(2).map(decodeURIComponent);
      if (segments.some((x) => !x.trim() || x === "." || x === ".." || /[/?#\\]/.test(x)))
        return null;
      return "/bots/" + segments.map(encodeURIComponent).join("/");
    } catch {
      return null;
    }
  }
  if (parts.length !== 4 || parts[0] !== "" || parts[1] !== "threads") {
    return null;
  }

  try {
    return encodeThreadDeepLink({
      environmentId: decodeURIComponent(parts[2] ?? ""),
      threadId: decodeURIComponent(parts[3] ?? ""),
    });
  } catch {
    return null;
  }
}

function botMessageDeepLink(data: PrivateBotNotificationData): string | null {
  const { environmentId, target } = data;
  if (
    [environmentId, ...(target.kind === "bot" ? [target.threadId] : [])].some(
      (segment) => segment === "." || segment === ".." || /[/\\?#]/.test(segment),
    )
  )
    return null;
  try {
    const environment = encodeURIComponent(environmentId);
    if (target.kind === "bot") {
      return `/threads/${environment}/${encodeURIComponent(target.threadId)}?botId=${encodeURIComponent(target.botId)}`;
    }
    const binding = encodeURIComponent(target.bindingId);
    const agent = encodeURIComponent(target.agentId);
    const session = encodeURIComponent(target.sessionKey);
    return `/openclaw/${environment}/chat?bindingId=${binding}&agentId=${agent}&sessionKey=${session}`;
  } catch {
    return null;
  }
}

export function threadDeepLinkOnScreen(pathname: string): string | null {
  const path = pathname.split(/[?#]/, 1)[0] ?? "";
  if (path.startsWith("/bots/")) return normalizeThreadDeepLink(path);
  const match = /^\/threads\/([^/]+)\/([^/]+)(?:\/|$)/.exec(path);
  return match ? normalizeThreadDeepLink(`/threads/${match[1]}/${match[2]}`) : null;
}

export function notificationTargetsScreen(response: unknown, pathname: string | null): boolean {
  if (!pathname) return false;
  const data = dataFromNotificationResponse(response);
  if (isPrivateAlert(data) && data.kind === "collaboration.room") {
    const match = /^\/openclaw\/([^/?#]+)\/room\/?(?:\?([^#]*))?$/.exec(pathname);
    if (!match?.[1]) return false;
    try {
      return (
        decodeURIComponent(match[1]) === data.environmentId &&
        new URLSearchParams(match[2] ?? "").get("roomId") === data.roomId
      );
    } catch {
      return false;
    }
  }
  if (isPrivateAlert(data) && data.kind === "usage.limit") return pathname === "/settings/usage";
  const openClawData =
    isPrivateAlert(data) && data.kind === "openclaw.attention"
      ? {
          kind: "bot.message",
          environmentId: data.environmentId,
          target: {
            kind: "openclaw",
            bindingId: data.bindingId,
            agentId: data.agentId,
            sessionKey: data.sessionKey,
          },
        }
      : data;
  if (isBotNotification(openClawData) && openClawData.target.kind === "openclaw") {
    const match = /^\/openclaw\/([^/?#]+)\/(agent|sessions|chat)\/?(?:\?([^#]*))?$/.exec(pathname);
    if (!match?.[1]) return false;
    const query = new URLSearchParams(match[3] ?? "");
    try {
      return (
        decodeURIComponent(match[1]) === openClawData.environmentId &&
        query.get("bindingId") === openClawData.target.bindingId &&
        query.get("agentId") === openClawData.target.agentId &&
        (match[2] === "chat"
          ? query.get("sessionKey") === openClawData.target.sessionKey
          : data?.kind === "bot.message" ||
            (isPrivateAlert(data) &&
              data.kind === "openclaw.attention" &&
              data.mainConversation === true))
      );
    } catch {
      return false;
    }
  }
  const href = extractAgentNotificationDeepLink(response);
  const thread = href && threadDeepLinkOnScreen(href);
  return thread !== null && thread === threadDeepLinkOnScreen(pathname);
}

export function extractAgentNotificationDeepLink(response: unknown): string | null {
  const data = dataFromNotificationResponse(response);
  if (isPrivateAlert(data)) {
    switch (data.kind) {
      case "collaboration.room":
        if (
          [data.environmentId, data.roomId].some(
            (segment) =>
              !segment.trim() || segment === "." || segment === ".." || /[/\\?#]/.test(segment),
          )
        )
          return null;
        return `/openclaw/${encodeURIComponent(data.environmentId)}/room?roomId=${encodeURIComponent(data.roomId)}`;
      case "openclaw.attention":
        return botMessageDeepLink({
          kind: "bot.message",
          environmentId: data.environmentId,
          target: {
            kind: "openclaw",
            bindingId: data.bindingId,
            agentId: data.agentId,
            sessionKey: data.sessionKey,
          },
        });
      case "usage.limit":
        return "/settings/usage";
      case "agent.notification":
      case "thread.notification":
        return encodeThreadDeepLink(data);
    }
  }
  if (
    typeof data?.kind === "string" &&
    [
      "collaboration.room",
      "openclaw.attention",
      "usage.limit",
      "agent.notification",
      "thread.notification",
    ].includes(data.kind)
  )
    return null;
  if (data?.kind === "bot.message")
    return isBotNotification(data) ? botMessageDeepLink(data) : null;
  const deepLink = data?.deepLink;
  if (typeof deepLink === "string") {
    const normalizedDeepLink = normalizeThreadDeepLink(deepLink);
    if (normalizedDeepLink) {
      return normalizedDeepLink;
    }
  }

  const environmentId = data?.environmentId;
  const threadId = data?.threadId;
  if (typeof environmentId === "string" && typeof threadId === "string") {
    return encodeThreadDeepLink({ environmentId, threadId });
  }
  return null;
}

export function routeAgentNotificationResponseOnce(input: {
  readonly handledResponseIds: Set<string>;
  readonly response: unknown;
  readonly navigate: (deepLink: string) => void;
}): void {
  const responseId = identifierFromNotificationResponse(input.response);
  if (responseId && input.handledResponseIds.has(responseId)) {
    return;
  }
  const deepLink = extractAgentNotificationDeepLink(input.response);
  if (deepLink) {
    input.navigate(deepLink);
  }
  if (responseId) {
    input.handledResponseIds.add(responseId);
  }
}
