import { render } from "@solidjs/web";
import { createSignal, Errored, onCleanup } from "solid-js";
import { ApplicationProvider } from "@control-ui/lib/reactive/context.ts";
import { createAgentIdentityCapability } from "@control-ui/lib/agents/identity.ts";
import { createAgentCapability } from "@control-ui/lib/agents/index.ts";
import { createAgentSelectionCapability } from "@control-ui/app/agent-selection.ts";
import { createChannelCapability } from "@control-ui/lib/channels/index.ts";
import { createRuntimeConfigCapability } from "@control-ui/lib/config/runtime-config-capability.ts";
import { createApplicationUpdateOverlays } from "@control-ui/app/overlays-updates.ts";
import {
  bindCronInventory,
  receiveCronInventoryEvent,
} from "@control-ui/lib/cron/inventory-connection.ts";
import { createSessionCapability } from "@control-ui/lib/sessions/index.ts";
import { pathForRoute } from "@control-ui/app-route-paths.ts";
import { sessionRefFromPath } from "@control-ui/app-session-route-paths.ts";
import { i18n, isSupportedLocale } from "@control-ui/i18n/index.ts";
import { UsagePage } from "@control-ui/pages/usage/usage-page.tsx";
import { loadUsageRouteData } from "@control-ui/pages/usage/route-loader.ts";
import { PluginsPage } from "@control-ui/pages/plugins/plugins-page.tsx";
import { renderSolid as Automations } from "@control-ui/pages/cron/cron-page.tsx";
import "@control-ui/styles.css";
import "@control-ui/styles/settings.css";
import "@control-ui/styles/native-embed.css";

const native = window.ReactNativeWebView;
function post(message) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- the React Native WebView bridge accepts a single string
  if (native) native.postMessage(JSON.stringify(message));
  else window.parent.postMessage(JSON.parse(JSON.stringify(message)), "*");
}
const pending = new Map();
let sequence = 0;
const listeners = new Set();
const eventListeners = new Set();
function subscribe(set, listener) {
  set.add(listener);
  return () => set.delete(listener);
}
function request(method, params = {}, { signal } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const abort = () => {
      pending.delete(id);
      reject(signal.reason);
    };
    pending.set(id, {
      complete(reply) {
        signal?.removeEventListener("abort", abort);
        if (reply.error !== undefined) reject(new Error(reply.error));
        else resolve(reply.value);
      },
    });
    signal?.addEventListener("abort", abort, { once: true });
    post({ kind: "request", id, method, params });
  });
}
function report(error) {
  const detail = error instanceof Error ? error.message : String(error);
  post({ kind: "error", detail });
}
const routeForPage = { usage: "usage", plugins: "plugin-settings", automations: "cron" };
let notifyGatewayEvent;
let present;
let latestPresentation;
function appearance(dark) {
  const theme = dark ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themeMode = theme;
}
function loadCurrentUsage(context, abort, setData) {
  const gateway = context.gateway;
  void loadUsageRouteData(
    context,
    { shouldRun: () => !abort.signal.aborted, signal: abort.signal },
    {
      gateway,
      gatewaySnapshot: gateway.snapshot,
      agentId: context.agentSelection.state.scopeId,
      date: new Date(),
    },
  ).then(
    (value) => {
      if (!abort.signal.aborted) setData(value);
    },
    (cause) => {
      if (!abort.signal.aborted) report(cause);
    },
  );
}
function EmbeddedUsage({ context }) {
  const [data, setData] = createSignal();
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  loadCurrentUsage(context, abort, setData);
  return <UsagePage routeData={data()} />;
}
async function mount(input) {
  window.__OPENCLAW_NATIVE_EMBED__ = {
    platform: input.platform,
    formFactor: input.platform === "macos" ? "desktop" : "phone",
  };
  document.documentElement.classList.add(
    "openclaw-native-embed",
    "openclaw-native-" + input.platform,
  );
  appearance(input.dark);
  window.openClawPanelLocale = input.translations;
  const locale = { zh: "zh-CN", ja: "ja-JP" }[input.language] ?? input.language;
  if (isSupportedLocale(locale)) await i18n.setLocale(locale);
  const client = { request, gatewayUrl: input.hello.gatewayUrl };
  const hello = {
    auth: { role: "operator", scopes: input.hello.scopes },
    features: {
      methods: input.hello.methods,
      events: input.hello.events,
    },
    snapshot: {},
  };
  let snapshot = {
    phase: "connected",
    client,
    hello,
    assistantAgentId: input.agentId,
    sessionKey: input.sessionKey,
    offlineStable: false,
    lastError: null,
    selfUser: null,
  };
  const gateway = {
    get snapshot() {
      return snapshot;
    },
    connection: { gatewayUrl: input.hello.gatewayUrl, password: "", token: "" },
    connectionRevision: 1,
    subscribe: (listener) => subscribe(listeners, listener),
    subscribeEvents: (listener) => subscribe(eventListeners, listener),
  };
  const publish = (patch) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener(snapshot);
  };
  notifyGatewayEvent = (event) => {
    if (event.event === "chat.metadata.changed") {
      const { agentId, usageUpdatedAt, usageRefreshFailed } = event.payload;
      const previous = snapshot.usagePublications?.[agentId];
      if (usageUpdatedAt > (previous?.usageUpdatedAt ?? 0)) {
        const committedAt = usageRefreshFailed ? (previous?.committedAt ?? 0) : usageUpdatedAt;
        publish({
          usagePublications: {
            ...snapshot.usagePublications,
            [agentId]: { usageUpdatedAt, committedAt, usageRefreshFailed },
          },
        });
      }
    }
    if (event.event === "plugins.changed" || event.event === "plugins.controlUi.changed")
      publish({
        pluginCapabilities: { generation: (snapshot.pluginCapabilities?.generation ?? 0) + 1 },
      });
    receiveCronInventoryEvent(client, event);
    for (const listener of eventListeners) listener(event);
  };
  const agents = createAgentCapability(gateway);
  const agentSelection = createAgentSelectionCapability(gateway, agents);
  agentSelection.set(input.agentId);
  let runtimeConfig, sessions, channels, overlays;
  function pluginUpdates() {
    const readers = new Set();
    const state = createApplicationUpdateOverlays(gateway, () => {
      for (const listener of readers) listener();
    });
    gateway.subscribe(state.synchronizeGateway);
    gateway.subscribeEvents((event) => {
      if (event.event === "update.run.changed") state.handleUpdateRunChanged(event.payload);
    });
    state.synchronizeGateway(snapshot);
    return {
      get snapshot() {
        return state.snapshot;
      },
      subscribe: (listener) => subscribe(readers, listener),
    };
  }
  bindCronInventory(client, hello);
  const routeListeners = new Set();
  const initialId = routeForPage[input.page];
  const [route, setRoute] = createSignal({
    id: initialId,
    pathname: pathForRoute(initialId, ""),
    search: "",
    hash: "",
  });
  function navigate(id, options = {}) {
    const pathname = options.pathname || pathForRoute(id, "");
    if (["chat", "dashboards", "workboard"].includes(id)) {
      const search = new URLSearchParams(options.search);
      const ref = sessionRefFromPath(pathname, "");
      const sessionKey =
        search.get("__openclawSessionKey") ??
        search.get("session") ??
        (ref?.kind === "literal"
          ? ref.sessionKey
          : ref?.kind === "short"
            ? ref.literalSessionKey
            : ref?.kind === "main"
              ? "agent:" + ref.agentId + ":main"
              : undefined);
      if (sessionKey)
        post({
          kind: "conversation",
          sessionKey,
          agentId: ref?.agentId ?? agentSelection.state.selectedId ?? input.agentId,
        });
      return;
    }
    if (!["usage", "plugin-settings", "plugins", "cron"].includes(id)) return;
    const next = { id, pathname, search: options.search ?? "", hash: options.hash ?? "" };
    setRoute(next);
    for (const listener of routeListeners) listener({ location: next });
  }
  const context = {
    basePath: "",
    resourceBasePath: "",
    gateway,
    agents,
    agentIdentity: createAgentIdentityCapability(gateway),
    agentSelection,
    get runtimeConfig() {
      return (runtimeConfig ??= createRuntimeConfigCapability(gateway));
    },
    get overlays() {
      return (overlays ??= pluginUpdates());
    },
    get sessions() {
      return (sessions ??= createSessionCapability(gateway, agentSelection));
    },
    navigate,
    replace: navigate,
    router: {
      getState: () => ({ location: route() }),
      subscribe: (listener) => subscribe(routeListeners, listener),
    },
    acquireChannels: () => (channels ??= createChannelCapability(gateway)),
  };
  let currentPage = input.page;
  present = (message) => {
    appearance(message.dark);
    if (snapshot.sessionKey !== message.sessionKey) publish({ sessionKey: message.sessionKey });
    if (currentPage !== message.page) {
      currentPage = message.page;
      navigate(routeForPage[message.page]);
    }
  };
  if (latestPresentation) present(latestPresentation);
  if (input.hello.methods.includes("users.self")) {
    void request("users.self")
      .then((result) => {
        publish({ selfUser: result.profile ?? null });
      })
      .catch(() => {});
  }
  const element = document.getElementById("root");
  render(
    () => (
      <Errored
        fallback={(error) => {
          report(error());
          return null;
        }}
      >
        <ApplicationProvider value={context} host={element}>
          {route().id === "usage" ? (
            <EmbeddedUsage context={context} />
          ) : route().id !== "cron" ? (
            <PluginsPage
              surface={route().id === "plugins" ? "discovery" : "settings"}
              routeData={{ location: route() }}
            />
          ) : (
            <Automations data={route().search} />
          )}
        </ApplicationProvider>
      </Errored>
    ),
    element,
  );
}
let mounted = false;
function receive(message) {
  if (message.kind === "init" && !mounted) {
    mounted = true;
    void mount(message).catch(report);
  } else if (message.kind === "reply") {
    const job = pending.get(message.id);
    if (job) {
      pending.delete(message.id);
      job.complete(message);
    }
  } else if (message.kind === "present") {
    latestPresentation = message;
    present?.(message);
  } else if (message.kind === "event") {
    notifyGatewayEvent?.({ event: message.event, payload: message.payload });
  }
}
if (native) window.t3OpenClawReceive = receive;
else
  window.addEventListener("message", (event) => {
    if (event.source === window.parent) receive(event.data);
  });
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!event.isTrusted || event.defaultPrevented || !link || link.hasAttribute("download")) return;
  const href = link.getAttribute("href");
  if (href && /^https?:\/\//i.test(href)) {
    event.preventDefault();
    post({ kind: "external", url: href });
  }
});
post({ kind: "ready" });
