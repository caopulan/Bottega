import type { DeviceIdentity, GatewayClient, GatewayClientOptions } from "@openclaw/gateway-client";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- The Gateway SDK signs device challenges synchronously with an Ed25519 PEM key.
import * as NodeCrypto from "node:crypto";
import { normalizeHostname } from "@renaissancemind/shared/hostClassification";
import {
  OpenClawError,
  OpenClawPanelMethod,
  OpenClawFileErrorDetails,
  isOpenClawSessionFileMethod,
  openClawAllows,
  type OpenClawConfigure,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const Identity = Schema.Struct({
  deviceId: Schema.String,
  publicKeyPem: Schema.String,
  privateKeyPem: Schema.String,
});
export const Binding = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  publicConsoleUrl: Schema.NullOr(Schema.String),
  auth: Schema.Literals(["token", "password", "bootstrap"]),
  credential: Schema.NullOr(Schema.String),
  identity: Identity,
});
export type Binding = typeof Binding.Type;
export const DeviceToken = Schema.Struct({
  token: Schema.String,
  scopes: Schema.Array(Schema.String),
});
export type DeviceToken = typeof DeviceToken.Type;

function isLoopbackGateway(raw: string) {
  const { hostname } = new URL(raw);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function isLocalHostGateway(
  raw: string,
  localHostname: string,
  magicDnsName?: string | null,
) {
  if (isLoopbackGateway(raw)) return true;
  const host = normalizeHostname(new URL(raw).hostname);
  const local = normalizeHostname(localHostname);
  if (magicDnsName && host === normalizeHostname(magicDnsName)) return true;
  if (!local || !host) return false;
  return host === local || host === `${local.split(".")[0]}.local`;
}

function endpoint(value: string, consolePage: boolean) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new OpenClawError({ reason: "invalid" });
  }
  const secure = consolePage ? "https:" : "wss:";
  const local = consolePage ? "http:" : "ws:";
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== secure && !(url.protocol === local && isLoopbackGateway(url.href)))
  ) {
    throw new OpenClawError({ reason: "invalid" });
  }
  return url.href;
}
export function gatewayHealthUrl(value: string) {
  const url = new URL(endpoint(value, false));
  url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  url.pathname = "/healthz";
  return url;
}
const publicBytes = (pem: string) => {
  const x = NodeCrypto.createPublicKey(pem).export({ format: "jwk" }).x;
  if (!x) throw new Error("Invalid Ed25519 identity");
  return Buffer.from(x, "base64url");
};
function makeIdentity(): DeviceIdentity {
  const key = NodeCrypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    deviceId: NodeCrypto.createHash("sha256").update(publicBytes(key.publicKey)).digest("hex"),
    publicKeyPem: key.publicKey,
    privateKeyPem: key.privateKey,
  };
}
export function createBinding(
  input: Extract<typeof OpenClawConfigure.Type, { kind: "connect" }>,
  previous: Binding | null,
): Binding {
  const url = endpoint(input.url, false);
  const same = previous?.url === url ? previous : null;
  return {
    id: same?.id ?? NodeCrypto.randomUUID(),
    url,
    publicConsoleUrl: input.consoleUrl ? endpoint(input.consoleUrl, true) : null,
    auth: input.auth,
    credential: input.credential ?? (same?.auth === input.auth ? same.credential : null),
    identity: same?.identity ?? makeIdentity(),
  };
}

export interface GatewayEvent {
  readonly event: string;
  readonly payload?: unknown;
}
export const isOpenClawError = Schema.is(OpenClawError);
const decodeFileError = Schema.decodeUnknownOption(OpenClawFileErrorDetails);
export function mapGatewayError(error: unknown): OpenClawError {
  if (isOpenClawError(error)) return error;
  if (!(error instanceof Error)) return new OpenClawError({ reason: "unavailable" });
  const code = "code" in error ? String(error.code) : "";
  const detail =
    "details" in error &&
    typeof error.details === "object" &&
    error.details !== null &&
    "code" in error.details
      ? String(error.details.code)
      : "";
  const text = [code, detail, error.message].join(" ").toLowerCase();
  const reason = /pairing.required|not.paired/.test(text)
    ? "pairing"
    : /^gateway closed \(/i.test(error.message)
      ? "disconnected"
      : /scope|permission|unauthoriz|forbidden|access.denied|not.allowed/.test(text)
        ? "forbidden"
        : /conflict|mismatch|changed since|stale|precondition|revision/.test(text)
          ? "conflict"
          : /not.found|unknown session|unknown agent|chat for this run is unavailable/.test(text)
            ? "missing"
            : /unknown.method|not.supported|method.not.found|enable the (?:bottega|t3) collaboration channel|(?:bottega|t3) discussion channel requires verified openclaw/.test(
                  text,
                )
              ? "unsupported"
              : /invalid.request|invalid.param/.test(text)
                ? "invalid"
                : "unavailable";
  return new OpenClawError({ reason });
}

const MediaTicket = Schema.decodeUnknownSync(
  Schema.Struct({
    available: Schema.Literal(true),
    mediaTicket: Schema.String,
    mediaTicketExpiresAt: Schema.String,
    mimeType: Schema.optionalKey(Schema.String),
    sizeBytes: Schema.optionalKey(Schema.Number),
  }),
);
const probeableGatewayMethods = new Set([
  "sessions.usage",
  "sessions.usage.timeseries",
  "sessions.usage.logs",
  "progressCard.get",
  "progressCard.refresh",
  "chat.message.get",
  "canvas.document.view",
  // The collaboration plugin can be registered after the Gateway's initial hello.
  "bottega.collaboration.status",
  "bottega.collaboration.discuss",
  "bottega.collaboration.chat",
  "bottega.collaboration.progress",
]);
export const canRequestGatewayMethod = (advertised: ReadonlySet<string>, method: string) =>
  advertised.has(method) || probeableGatewayMethods.has(method);
const panelEvents = new Set([
  "cron",
  "cron.inventory.changed",
  "config.changed",
  "agents.changed",
  "plugins.changed",
  "update.run.changed",
  "plugins.install.progress",
  "plugins.controlUi.changed",
  "chat.metadata.changed",
]);
export const isPanelEvent = (event: string) => panelEvents.has(event);

export type OpenClawGateway = Awaited<ReturnType<typeof connectGateway>>;
export async function connectGateway(
  binding: Binding,
  saved: DeviceToken | null,
  saveToken: (token: DeviceToken | null) => Promise<void>,
  publish: (event: GatewayEvent) => void,
  local = isLoopbackGateway(binding.url),
) {
  // Loading the protocol validators is only necessary for an environment with a bound Gateway.
  const { GatewayClient, GatewaySessionMessageSubscriptionCoordinator } =
    await import("@openclaw/gateway-client");
  let token = saved;
  let current = true;
  let state: typeof OpenClawDirectory.Type.state = "connecting";
  let detail: string | null = null;
  let pairingRequestId: string | null = null;
  let scopes: readonly string[] = [];
  let methods = new Set<string>();
  let attachmentLimits: { maxBytes: number; maxImageBytes: number; maxPayload: number } | undefined;
  let panelEvents: string[] = [];
  let epoch = 0;
  const selected = new Map<string, { agentId: string; key: string; count: number }>();
  const activeLeases = new Map<string, () => void>();
  const notify = () => publish({ event: "t3.connection" });
  const releaseSubscriptions = () => {
    epoch++;
    activeLeases.clear();
    coordinator.reset();
  };
  const syncSelected = async (agentId: string, key: string) => {
    const id = JSON.stringify([agentId, key]);
    const generation = epoch;
    const owner = coordinator;
    try {
      const lease = await owner.acquire(key, {
        agentId,
        ...(openClawAllows(scopes, "approval") ? { includeApprovals: true } : {}),
      });
      if (!current || generation !== epoch) return;
      if (!selected.has(id)) {
        await owner.release(lease);
        return;
      }
      const previous = activeLeases.get(id);
      previous?.();
      activeLeases.set(id, () => {
        void owner.release(lease).catch(() => undefined);
      });
      publish({ event: "t3.session.ready", payload: { agentId, sessionKey: key } });
    } catch (cause) {
      if (current && generation === epoch)
        publish({
          event: "t3.session.failure",
          payload: { agentId, sessionKey: key, reason: mapGatewayError(cause).reason },
        });
    }
  };
  const options: GatewayClientOptions = {
    url: binding.url,
    minProtocol: 4,
    maxProtocol: 4,
    role: "operator",
    mode: "backend",
    clientDisplayName: "Bottega",
    deviceIdentity: { ...binding.identity },
    scopes: [
      "operator.read",
      "operator.write",
      "operator.questions",
      "operator.approvals",
      "operator.admin",
    ],
    caps: [
      "session-scoped-events",
      "inline-widgets",
      "approvals",
      "exec-approvals",
      "plugin-approvals",
    ],
    ...(binding.credential && !saved
      ? { [binding.auth === "bootstrap" ? "bootstrapToken" : binding.auth]: binding.credential }
      : {}),
    hostDeps: {
      publicKeyRawBase64UrlFromPem: (pem) => publicBytes(pem).toString("base64url"),
      signDevicePayload: (pem, payload) =>
        NodeCrypto.sign(null, Buffer.from(payload), pem).toString("base64url"),
      loadDeviceAuthToken: () => (token ? { token: token.token, scopes: [...token.scopes] } : null),
      storeDeviceAuthToken: async (receipt) => {
        receipt.assertCurrent?.();
        if (
          !current ||
          (receipt.expectedToken !== undefined && receipt.expectedToken !== (token?.token ?? null))
        )
          return;
        const next = { token: receipt.token, scopes: receipt.scopes };
        await saveToken(next);
        token = next;
      },
      clearDeviceAuthToken: async (receipt) => {
        receipt.assertCurrent?.();
        if (
          !current ||
          (receipt.expectedToken !== undefined && receipt.expectedToken !== token?.token)
        )
          return;
        await saveToken(null);
        token = null;
      },
    },
    onHelloOk: (hello) => {
      if (!current) return;
      releaseSubscriptions();
      coordinator = new GatewaySessionMessageSubscriptionCoordinator(client);
      state = "ready";
      pairingRequestId = null;
      detail = null;
      scopes = hello.auth?.scopes ?? token?.scopes ?? [];
      methods = new Set(hello.features.methods);
      attachmentLimits = hello.policy.attachments
        ? { ...hello.policy.attachments, maxPayload: hello.policy.maxPayload }
        : undefined;
      panelEvents = hello.features.events.filter(isPanelEvent);
      if (methods.has("sessions.subscribe"))
        void client.request("sessions.subscribe", {}).catch(() => undefined);
      for (const s of selected.values()) void syncSelected(s.agentId, s.key);
      notify();
    },
    onEvent: (event) => {
      if (current && event.event !== "tick" && event.event !== "presence") publish(event);
    },
    onGap: () => {
      if (current) publish({ event: "t3.resync" });
    },
    onConnectError: (error) => {
      if (!current) return;
      const failure = mapGatewayError(error);
      state = failure.reason === "pairing" ? "pairing" : "offline";
      const details = "details" in error ? error.details : null;
      const requestId =
        typeof details === "object" &&
        details &&
        "requestId" in details &&
        typeof details.requestId === "string" &&
        /^[A-Za-z0-9_-]{1,128}$/.test(details.requestId)
          ? details.requestId
          : null;
      pairingRequestId = state === "pairing" ? requestId : null;
      detail = failure.message;
      notify();
    },
    onClose: () => {
      if (!current) return;
      releaseSubscriptions();
      if (state === "ready" || state === "connecting") {
        state = "offline";
        detail = null;
      }
      notify();
    },
    fitScopesToApprovedGrant: (approved) => approved,
  };
  const client: GatewayClient = new GatewayClient(options);
  let coordinator = new GatewaySessionMessageSubscriptionCoordinator(client);
  client.start();
  return {
    binding,
    local,
    supports(method: string) {
      return state === "ready" && methods.has(method);
    },
    get attachmentLimits() {
      return attachmentLimits;
    },
    get scopes() {
      return scopes;
    },
    panelHello() {
      return {
        gatewayUrl: binding.url,
        scopes,
        methods: [...methods].filter(Schema.is(OpenClawPanelMethod)),
        events: panelEvents,
      };
    },
    status() {
      const consoleUrl = new URL(binding.url);
      consoleUrl.protocol = consoleUrl.protocol === "wss:" ? "https:" : "http:";
      return {
        state,
        auth: binding.auth,
        bindingId: binding.id,
        url: binding.url,
        consoleUrl: consoleUrl.href,
        publicConsoleUrl: binding.publicConsoleUrl,
        hasSavedCredential: !!binding.credential || !!token?.token,
        ...(state === "pairing" && pairingRequestId ? { pairingRequestId } : {}),
        chatAttachments: state === "ready" && methods.has("chat.send"),
        canCreateAgent:
          state === "ready" && methods.has("agents.create") && openClawAllows(scopes, "admin"),
        detail,
        scopes,
      };
    },
    watchSession(agentId: string, key: string) {
      const id = JSON.stringify([agentId, key]);
      const entry = selected.get(id);
      if (entry) entry.count++;
      else {
        selected.set(id, { agentId, key, count: 1 });
        if (state === "ready") void syncSelected(agentId, key);
      }
      return () => {
        const row = selected.get(id);
        if (!row || --row.count > 0) return;
        selected.delete(id);
        activeLeases.get(id)?.();
        activeLeases.delete(id);
      };
    },
    async messageMedia(input: {
      agentId: string;
      sessionKey: string;
      source: string;
      messageId: string;
      filename: string;
    }) {
      if (!current || state !== "ready") throw new OpenClawError({ reason: "disconnected" });
      const credential = token?.token ?? (binding.auth === "token" ? binding.credential : null);
      if (!credential) throw new OpenClawError({ reason: "forbidden" });
      const gateway = new URL(binding.url);
      gateway.protocol = gateway.protocol === "wss:" ? "https:" : "http:";
      const url = new URL("/__openclaw__/assistant-media", gateway);
      url.search = new URLSearchParams({
        source: input.source,
        sessionKey: input.sessionKey,
        agentId: input.agentId,
        messageId: input.messageId,
        meta: "1",
      }).toString();
      // @effect-diagnostics-next-line globalFetch:off -- The rotating device credential stays inside the Promise-based Gateway adapter.
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${credential}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok)
        throw new OpenClawError({
          reason: response.status === 401 || response.status === 403 ? "forbidden" : "unavailable",
        });
      const ticket = MediaTicket(await response.json());
      if (!current || state !== "ready") throw new OpenClawError({ reason: "disconnected" });
      url.searchParams.delete("meta");
      url.searchParams.set("mediaTicket", ticket.mediaTicket);
      return {
        url: url.href,
        expiresAt: ticket.mediaTicketExpiresAt,
        filename: input.filename,
        mimeType: ticket.mimeType ?? "application/octet-stream",
        ...(ticket.sizeBytes === undefined ? {} : { sizeBytes: ticket.sizeBytes }),
      };
    },
    async request(
      method: string,
      params: Record<string, unknown>,
      options?: Parameters<GatewayClient["request"]>[2],
    ) {
      if (!current || state !== "ready")
        throw new OpenClawError({ reason: state === "pairing" ? "pairing" : "disconnected" });
      if (!canRequestGatewayMethod(methods, method))
        throw new OpenClawError({ reason: "unsupported" });
      const request = client.request<unknown>(method, params, options);
      // OpenClaw recognizes localized stop phrases before admitting a chat turn.
      const response =
        method === "chat.send" && params.workContext
          ? request.catch((cause: unknown) => {
              if (
                !(cause instanceof Error) ||
                !/working context is only supported for ordinary chat messages/i.test(cause.message)
              )
                throw cause;
              const { workContext: _context, ...command } = params;
              return client.request<unknown>(method, command, options);
            })
          : request;
      return response.catch((cause) => {
        if (
          method === "sessions.compact" &&
          typeof params.expectedSessionId === "string" &&
          cause instanceof Error &&
          /unexpected property ['"]expectedSessionId['"]/i.test(cause.message)
        )
          throw new OpenClawError({ reason: "unsupported" });
        const error = mapGatewayError(cause);
        if (
          isOpenClawSessionFileMethod(method) &&
          typeof cause === "object" &&
          cause !== null &&
          "details" in cause
        ) {
          const fileDetails = decodeFileError(cause.details);
          if (Option.isSome(fileDetails))
            throw new OpenClawError({ reason: error.reason, fileDetails: fileDetails.value });
        }
        throw error;
      });
    },
    async close() {
      current = false;
      selected.clear();
      releaseSubscriptions();
      await client.stopAndWait();
    },
  };
}
