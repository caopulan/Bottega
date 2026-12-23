import {
  EnvironmentId,
  isOpenClawCollaborationGroupKey,
  openClawCollaborationRoomId,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { isLocalLoopbackHost } from "./hostClassification.ts";
import { parseUrl } from "./url.ts";

export type BotLink = { readonly environmentId: EnvironmentId } & (
  | { readonly view: "room"; readonly roomId: string }
  | {
      readonly view: "chat";
      readonly bindingId: string;
      readonly agentId: string;
      readonly sessionKey: string;
    }
  | { readonly view: "agent"; readonly bindingId: string; readonly agentId: string }
);

const appPath = /^\/([^/]+)\/(chat|agent|room)$/;
const isEnvironmentId = Schema.is(EnvironmentId);
const webOrigins = new Set([
  "https://app.bottega.renaissancemind.ai",
  "https://bottega.renaissancemind.ai",
  "https://app.t3.codes",
]);

function validId(value: string | null, max = 256): value is string {
  return !!value && value.length <= max && value.trim() === value && !/[\p{Cc}]/u.test(value);
}

export function botLinkHref(link: BotLink): string {
  const params = new URLSearchParams();
  if (link.view === "room") {
    params.set("roomId", link.roomId);
  } else {
    params.set("bindingId", link.bindingId);
    params.set("agentId", link.agentId);
    if (link.view === "chat") params.set("sessionKey", link.sessionKey);
  }
  return `bottega://openclaw/${encodeURIComponent(link.environmentId)}/${link.view}?${params}`;
}

export function formatBotLink(link: BotLink, title: string): string {
  const label = title
    .replace(/[[\]\\`*_<>~]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return `[${label || "OpenClaw"}](${botLinkHref(link)})`;
}

export function botLinkSearch(link: BotLink): {
  env: EnvironmentId;
  room?: string;
  claw?: string;
  agent?: string;
  conversation?: string;
} {
  const env = link.environmentId;
  if (link.view === "room") return { env, room: link.roomId };
  return {
    env,
    claw: link.bindingId,
    agent: link.agentId,
    ...(link.view === "chat" ? { conversation: link.sessionKey } : {}),
  };
}

/** The app scheme names the native workspace. Older messages used a web or Electron route. */
export function parseBotLinkHref(href: string): BotLink | null {
  if (!href.includes("/openclaw/") && !href.includes("/bots?")) return null;
  const url = parseUrl(href);
  if (!url || url.username || url.password) return null;
  let params = url.searchParams;
  let env: string | null;
  let view: string;
  const native = /^(?:bottega|t3code)(?:-dev|-preview)?:$/.test(url.protocol);
  const path = native && url.host === "openclaw" ? appPath.exec(url.pathname) : null;
  if (path) {
    if (url.hash) return null;
    try {
      env = decodeURIComponent(path[1]!);
    } catch {
      return null;
    }
    view = path[2]!;
  } else {
    const desktop = native && url.host === "app";
    const loopback = /^https?:$/.test(url.protocol) && isLocalLoopbackHost(url.hostname);
    if (!desktop && !loopback && !webOrigins.has(url.origin)) return null;
    if (
      url.hash.startsWith("#/bots?") &&
      !url.search &&
      ["/", "", "/index.html"].includes(url.pathname)
    ) {
      params = new URLSearchParams(url.hash.slice("#/bots?".length));
    } else if (url.pathname !== "/bots" || url.hash) return null;
    env = params.get("env");
    view = params.has("room") ? "room" : params.has("conversation") ? "chat" : "agent";
  }
  if (!validId(env) || !isEnvironmentId(env) || /[/\\]/.test(env) || env === "." || env === "..")
    return null;
  if (view === "room") {
    const roomId = params.get(path ? "roomId" : "room");
    return validId(roomId) ? { view, environmentId: env, roomId } : null;
  }
  const bindingId = params.get(path ? "bindingId" : "claw");
  const agentId = params.get(path ? "agentId" : "agent");
  if (!validId(bindingId) || !validId(agentId)) return null;
  if (view === "agent") return { view, environmentId: env, bindingId, agentId };
  const sessionKey = params.get(path ? "sessionKey" : "conversation");
  if (!validId(sessionKey, 1024)) return null;
  if (sessionKey.startsWith("agent:") && !sessionKey.startsWith(`agent:${agentId}:`)) return null;
  if (isOpenClawCollaborationGroupKey(sessionKey)) {
    const roomId = openClawCollaborationRoomId(sessionKey);
    return roomId ? { view: "room", environmentId: env, roomId } : null;
  }
  return { view: "chat", environmentId: env, bindingId, agentId, sessionKey };
}

/** Loopback links in old replies sometimes paired the sender's environment with the peer's binding. */
export function resolveBotLink(
  link: BotLink,
  bindings: ReadonlyMap<EnvironmentId, string>,
): BotLink {
  if (link.view === "room" || bindings.get(link.environmentId) === link.bindingId) return link;
  const matches = [...bindings].filter(([, binding]) => binding === link.bindingId);
  return matches.length === 1 ? { ...link, environmentId: matches[0]![0] } : link;
}
