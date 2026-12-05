// @effect-diagnostics nodeBuiltinImport:off -- The host CLI issues the official one-use browser handoff.
import * as NodeCrypto from "node:crypto";
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import { ThreadId, type OpenClawDashboardInput } from "@t3tools/contracts";
import type { Page } from "playwright-core";
import * as Schema from "effect/Schema";

const prefix = "openclaw-dashboard:";
const hash = (value: string) => NodeCrypto.createHash("sha256").update(value).digest("hex");
export const isDashboardThread = (id: string) => id.startsWith(prefix);
export const ownsDashboardThread = (id: string, sessionId: string) =>
  id.startsWith(prefix + hash(sessionId) + ":");
export const dashboardThread = (sessionId: string, bindingId: string) =>
  ThreadId.make(prefix + hash(sessionId) + ":" + hash(bindingId));
export const dashboardProfileKey = (threadId: string) => hash(threadId);

const pages = { usage: "usage", plugins: "settings/plugins", automations: "automations" } as const;
export function dashboardPageUrl(consoleUrl: string, section: keyof typeof pages) {
  const url = new URL(consoleUrl);
  url.pathname = url.pathname.replace(/\/?$/, "/") + pages[section];
  return url.href;
}

const Handoff = Schema.Struct({ browserUrl: Schema.String, wsUrl: Schema.String });
const decodeHandoff = Schema.decodeUnknownOption(Schema.fromJsonString(Handoff));
const run = NodeUtil.promisify(NodeChildProcess.execFile);
export function readBrowserHandoff(output: string, gatewayUrl: string, consoleUrl: string) {
  const record = decodeHandoff(output);
  if (record._tag === "None") return null;
  const ws = URL.parse(record.value.wsUrl);
  const page = URL.parse(record.value.browserUrl);
  const base = new URL(consoleUrl);
  if (
    !ws ||
    !page ||
    ws.href !== new URL(gatewayUrl).href ||
    page.username ||
    page.password ||
    page.search ||
    page.origin !== base.origin ||
    page.pathname.replace(/\/$/, "") !== base.pathname.replace(/\/$/, "")
  )
    return null;
  const params = new URLSearchParams(page.hash.slice(1));
  const bootstrapToken = params.get("bootstrapToken");
  const target = params.get("gatewayUrl");
  return bootstrapToken &&
    params.get("bootstrapProfile") === "owner" &&
    target &&
    URL.parse(target)?.href === ws.href
    ? { bootstrapToken, bootstrapProfile: "owner", gatewayUrl: target }
    : null;
}

export interface DashboardGuest {
  readonly consoleUrl: string;
  readonly gatewayUrl: string;
  readonly language: string;
  readonly platform: typeof OpenClawDashboardInput.Type.platform;
}

export async function prepareDashboardPage(page: Page, guest: DashboardGuest) {
  const origin = new URL(guest.consoleUrl).origin;
  const presentation = {
    platform: guest.platform,
    formFactor: guest.platform === "macos" ? "desktop" : "phone",
  };
  await page.addInitScript({
    content: `if (window === window.top && location.origin === ${JSON.stringify(origin)}) {
      Object.defineProperty(window, "__OPENCLAW_NATIVE_EMBED__", {value: ${JSON.stringify(presentation)}});
    }`,
  });
  const ws = new URL(guest.gatewayUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(ws.hostname);
  const http = new URL(ws.href);
  http.protocol = ws.protocol === "wss:" ? "https:" : "http:";
  if (!local || http.origin !== origin) return;
  let requested = false;
  page.on("websocket", (socket) => {
    if (URL.parse(socket.url())?.href !== ws.href) return;
    let connectId: string | undefined;
    socket.on("framesent", ({ payload }) => {
      if (connectId || typeof payload !== "string" || !payload.includes('"connect"')) return;
      const request = decodeConnect(payload);
      if (request._tag === "Some") connectId = request.value.id;
    });
    socket.on("framereceived", ({ payload }) => {
      if (
        requested ||
        !connectId ||
        typeof payload !== "string" ||
        URL.parse(page.url())?.origin !== origin
      )
        return;
      const reply = decodeMissingAuth(payload);
      if (reply._tag === "None" || reply.value.id !== connectId) return;
      requested = true;
      const destination = page.url();
      // The CLI also returns shared credentials. Use only the single-use browser grant for this Gateway.
      void run("openclaw", ["dashboard", "--json"], {
        timeout: 30_000,
        maxBuffer: 64 * 1024,
        windowsHide: true,
      })
        .then(async ({ stdout }) => {
          const grant = readBrowserHandoff(stdout, guest.gatewayUrl, guest.consoleUrl);
          if (!grant || page.isClosed() || page.url() !== destination) return;
          const target = new URL(destination);
          target.hash = new URLSearchParams(grant).toString();
          // A fragment-only navigation lets the old app discard the grant before the new document boots.
          await page.goto("about:blank", { waitUntil: "commit" });
          await page.goto(target.href, { waitUntil: "commit" });
        })
        .catch(() => undefined);
    });
  });
}

const decodeConnect = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal("req"),
      method: Schema.Literal("connect"),
      id: Schema.String,
    }),
  ),
);
const decodeMissingAuth = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal("res"),
      ok: Schema.Literal(false),
      id: Schema.String,
      error: Schema.Struct({
        details: Schema.Struct({
          code: Schema.Literals(["AUTH_TOKEN_MISSING", "AUTH_PASSWORD_MISSING"]),
        }),
      }),
    }),
  ),
);
