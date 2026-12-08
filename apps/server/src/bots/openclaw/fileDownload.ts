import { OpenClawError } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { signOpenClawDownload } from "../../assets/AssetAccess.ts";
import { read } from "./wire.ts";

const Download = Schema.Struct({
  url: Schema.String,
  expiresAt: Schema.String,
  filename: Schema.optionalKey(Schema.String),
  artifact: Schema.optionalKey(Schema.Struct({ title: Schema.String })),
});

export const openClawDownload = Effect.fn("OpenClawBots.download")(function* (
  gatewayUrl: string,
  sessionKey: string,
  value: Schema.Json,
) {
  if (typeof value !== "object" || value === null || Array.isArray(value) || !("url" in value))
    return value;
  if ("artifact" in value && typeof value.url === "string") {
    const external = URL.parse(value.url);
    if (
      external &&
      (external.protocol === "https:" || external.protocol === "http:") &&
      !external.username &&
      !external.password
    )
      return value;
  }
  const ticket = yield* Effect.try({
    try: () => read(Download, value),
    catch: () => new OpenClawError({ reason: "unsupported" }),
  });
  const origin = new URL(gatewayUrl);
  origin.protocol = origin.protocol === "wss:" ? "https:" : "http:";
  const url = URL.parse(ticket.url, origin.href);
  const expiresAt = Date.parse(ticket.expiresAt);
  const filename = (ticket.filename ?? ticket.artifact?.title)?.split(/[\\/]/).at(-1);
  const outgoing = "/api/chat/media/outgoing/" + encodeURIComponent(sessionKey) + "/";
  if (
    !url ||
    url.origin !== origin.origin ||
    url.username ||
    url.password ||
    url.hash ||
    !filename ||
    !Number.isFinite(expiresAt) ||
    !(
      (/^\/api\/artifacts\/download\/[\w%-]+\/[\w-]+$/.test(url.pathname) && !url.search) ||
      (url.pathname === "/__openclaw__/assistant-media" &&
        url.searchParams.size === 5 &&
        url.searchParams.get("sessionKey") === sessionKey &&
        !!url.searchParams.get("agentId") &&
        !!url.searchParams.get("messageId") &&
        !!url.searchParams.get("mediaTicket") &&
        /^media:\/\/inbound\/[a-z0-9%._~-]+$/iu.test(url.searchParams.get("source") ?? "")) ||
      (url.pathname.startsWith(outgoing) &&
        /^[a-f0-9-]+\/(?:full|thumbnail)$/.test(url.pathname.slice(outgoing.length)) &&
        url.searchParams.size === 1 &&
        !!url.searchParams.get("mediaTicket"))
    )
  )
    return yield* new OpenClawError({ reason: "unsupported" });
  const path = yield* signOpenClawDownload(url, filename, expiresAt).pipe(
    Effect.mapError(() => new OpenClawError({ reason: "unavailable" })),
  );
  return { ...value, url: path };
});
