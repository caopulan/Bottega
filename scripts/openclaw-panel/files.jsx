import { render } from "@solidjs/web";
import { createMemo, createSignal, Errored, onCleanup } from "solid-js";
import { ApplicationProvider } from "@control-ui/lib/reactive/context.ts";
import { GatewayRequestError } from "@control-ui/api/gateway-connect-errors.ts";
import { i18n, isSupportedLocale } from "@control-ui/i18n/index.ts";
import { t } from "@control-ui/lib/reactive/i18n.ts";
import { createSessionScopedOperations } from "@control-ui/lib/sessions/session-scoped-operations.ts";
import { ChatFilesPanel } from "@control-ui/pages/chat/components/chat-files-panel.tsx";
import { ChatDetailPanel } from "@control-ui/pages/chat/components/chat-detail-panel.tsx";
import { projectTranscriptAttachments } from "@control-ui/pages/chat/components/chat-transcript-attachments.ts";
import {
  createSessionWorkspaceProps,
  openSessionWorkspaceFile,
  refreshSessionWorkspace,
  revealSessionWorkspaceFile,
} from "@control-ui/pages/chat/components/chat-session-workspace.ts";
import {
  browseSessionWorkspacePreviewPath,
  clearWorkspaceTimer,
  getSessionWorkspace,
  openSessionWorkspacePreview,
  pinSessionWorkspacePreview,
  requestCloseSessionWorkspacePreview,
  retainSessionWorkspaceArtifacts,
  selectSessionWorkspacePreview,
  sessionWorkspaceForHost,
  setSessionWorkspacePreviewDraft,
} from "@control-ui/pages/chat/components/chat-session-workspace-state.ts";
import "@control-ui/styles.css";
import "@control-ui/styles/rail-header.css";
import "@control-ui/styles/chat/sidebar.css";
import "@control-ui/styles/chat/side-panel.css";
import "@control-ui/styles/chat/mobile-host.css";
import "@control-ui/styles/chat/sidebar-panels.css";
import "@control-ui/styles/sidebar-markdown.css";
import "@control-ui/styles/native-embed.css";
import { bindFileTransfer, resolveArtifactDownloadSource } from "./files-transfer.js";
import "./files.css";

const native = window.ReactNativeWebView;
const pending = new Map();
let sequence = 0;
let host;
const changes = new EventTarget();
function on(type, listener) {
  changes.addEventListener(type, listener);
  return () => changes.removeEventListener(type, listener);
}
function post(message) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- React Native accepts one serialized message
  if (native) native.postMessage(JSON.stringify(message));
  else window.parent.postMessage(message, "*");
}
function sendRequest(message) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    post({ ...message, id });
  });
}
function request(method, params) {
  return sendRequest({ kind: "request", method, params });
}
bindFileTransfer((kind, params) => sendRequest({ kind, ...params }));
function report(error) {
  post({ kind: "error", detail: error instanceof Error ? error.message : String(error) });
}
function appearance(dark) {
  document.documentElement.dataset.theme = document.documentElement.dataset.themeMode = dark
    ? "dark"
    : "light";
}
function renderFileDetail(detail, state, input, presentation, catalog, attachmentRuntime) {
  const file = () => (detail.content.kind === "file" ? detail.content : detail.content.file);
  return detail.content.kind === "loading" ? (
    <div role="status">{t("common.loading")}</div>
  ) : detail.content.kind === "unavailable" ? (
    <div role="alert">{detail.content.message}</div>
  ) : (
    <ChatDetailPanel
      class="chat-sidebar"
      content={detail.content}
      embedded={true}
      panelActive={true}
      filePresentation={presentation}
      panelPresentation={presentation}
      filePresented={true}
      attachmentRuntime={attachmentRuntime}
      basePath=""
      embedSandboxMode="strict"
      allowExternalEmbedUrls={false}
      execNode={null}
      canvasPluginSurfaceUrl={null}
      fileNavigation={detail.content.navigation ?? null}
      fileBack={
        presentation === "mobile"
          ? {
              label: t("chat.sidePanel.files"),
              onBack: () => selectSessionWorkspacePreview(state, null),
            }
          : undefined
      }
      fileWorkspace={
        file()
          ? {
              path: file().path,
              rootLabel: t("chat.workspaceFiles.root"),
              catalog: catalog(),
              showingFolder: catalog().folderView,
              onBrowsePath: (path) =>
                browseSessionWorkspacePreviewPath(state, detail.previewId, path),
            }
          : undefined
      }
      onFileInteraction={() => pinSessionWorkspacePreview(state, detail.previewId)}
      onFileDraftChange={(draft) => setSessionWorkspacePreviewDraft(state, detail.previewId, draft)}
      onOpenWorkspaceFile={(target) => openSessionWorkspaceFile(state, target)}
      onRevealInWorkspace={(path) => revealSessionWorkspaceFile(state, path)}
      onBrowseFiles={detail.onBrowseFiles}
      onOpenSessionLink={(target) =>
        post({
          kind: "conversation",
          sessionKey: target.sessionKey,
          agentId: target.agentId ?? input.agentId,
        })
      }
    />
  );
}

function Files({ state, input }) {
  const presentation = input.platform === "macos" ? "desktop" : "mobile";
  const owner = sessionWorkspaceForHost(state);
  const [revision, setRevision] = createSignal(0, { ownedWrite: true });
  const unsubscribe = owner.subscribe(() => setRevision((n) => n + 1));
  const release = retainSessionWorkspaceArtifacts(state);
  onCleanup(() => {
    unsubscribe();
    release();
    clearWorkspaceTimer(state.sessionWorkspaceState);
    state.disconnect();
  });
  const workspace = () => {
    revision();
    return getSessionWorkspace(state);
  };
  const attachmentRuntime = {
    sessionKey: input.sessionKey,
    agentId: input.agentId,
    connectionEpoch: 1,
    mediaReadAllowed: true,
    onFindWorkspaceFile: (target) => openSessionWorkspaceFile(state, target),
    resolveArtifactDownload: (target, signal) =>
      resolveArtifactDownloadSource(
        state,
        { ...target, sessionKey: input.sessionKey, agentId: input.agentId },
        signal,
      ),
  };
  const catalogAttachments = createMemo(() => workspace().artifacts?.attachments);
  const attachments = createMemo(() => {
    const snapshot = catalogAttachments();
    if (!snapshot) return undefined;
    return projectTranscriptAttachments(
      {
        messages: snapshot.messages,
        sessionId: snapshot.sessionId,
        sessionKey: input.sessionKey,
        connectionEpoch: 1,
        coverage: snapshot.truncated ? "partial" : "complete",
        loading: false,
      },
      attachmentRuntime,
      state.handleOpenSidebar,
    );
  });
  const catalog = createMemo(() => {
    revision();
    return createSessionWorkspaceProps(state, {
      presentation,
      openIntent: "navigate",
      expanded: true,
      presented: true,
      draftScope: input.fileDraftScope,
      transcriptAttachments: attachments(),
    });
  });
  const select = (id) => selectSessionWorkspacePreview(state, id);
  const renderDetail = (detail) =>
    renderFileDetail(detail, state, input, presentation, catalog, attachmentRuntime);
  return (
    <ChatFilesPanel
      sessionKey={input.sessionKey}
      presentation={presentation}
      tabsInHeader={workspace().previews.length === 0 || presentation === "mobile"}
      previews={workspace().previews}
      activeId={workspace().activePreviewId}
      treeVisible={catalog().navigation?.treeVisible !== false}
      folderView={catalog().folderView}
      workspace={catalog()}
      browserPresented={() =>
        presentation === "desktop" || workspace().activePreviewId === null || catalog().folderView
      }
      renderDetail={renderDetail}
      onSelect={select}
      onClose={(id) => requestCloseSessionWorkspacePreview(state, id)}
    />
  );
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
  const scope = { client };
  const lifetime = new AbortController();
  const state = {
    get connected() {
      return !lifetime.signal.aborted;
    },
    disconnect() {
      lifetime.abort();
      changes.dispatchEvent(new Event("change"));
    },
    connectionEpoch: 1,
    client,
    sessionKey: input.sessionKey,
    assistantAgentId: input.agentId,
    agentsList: { agents: [{ id: input.agentId }], defaultId: input.agentId },
    hello: { auth: { role: "operator", scopes: input.hello.scopes }, features: input.hello },
    sessions: createSessionScopedOperations({
      connection: {
        capture: () => (state.connected ? scope : null),
        isCurrent: (item) => state.connected && item === scope,
      },
    }),
    handleOpenSidebar(content) {
      if (!content) return selectSessionWorkspacePreview(state, null);
      const label =
        content.fileTab?.label ??
        content.title ??
        content.name ??
        content.path ??
        t("chat.sidePanel.files");
      const id =
        content.fileTab?.id ?? content.sourceIdentity ?? content.src ?? content.path ?? label;
      openSessionWorkspacePreview(state, id, label, content);
    },
  };
  host = state;
  const snapshot = {
    phase: "connected",
    client,
    hello: state.hello,
    sessionKey: input.sessionKey,
    assistantAgentId: input.agentId,
  };
  const context = {
    basePath: "",
    resourceBasePath: "",
    gateway: {
      snapshot,
      connectionRevision: 1,
      connection: { gatewayUrl: input.hello.gatewayUrl },
      subscribe: (listener) => on("change", () => listener(snapshot)),
      subscribeEvents: (listener) => on("gateway", ({ detail }) => listener(detail)),
    },
    agentSelection: {
      state: { selectedId: input.agentId, scopeId: input.agentId },
      subscribe: (listener) => on("change", listener),
    },
  };
  const element = document.getElementById("root");
  if (input.platform !== "macos") element.classList.add("sidebar-region--mobile-host");
  render(
    () => (
      <Errored
        fallback={(error) => {
          report(error());
          return null;
        }}
      >
        <ApplicationProvider value={context} host={element}>
          <Files state={state} input={input} />
        </ApplicationProvider>
      </Errored>
    ),
    element,
  );
}
let started = false;
function receive(message) {
  if (message.kind === "init" && !started) {
    started = true;
    void mount(message).catch(report);
  } else if (message.kind === "reply") {
    const job = pending.get(message.id);
    if (!job) return;
    pending.delete(message.id);
    if (message.error !== undefined)
      job.reject(
        message.fileDetails
          ? new GatewayRequestError({
              code: "UNAVAILABLE",
              message: message.error,
              details: message.fileDetails,
            })
          : new Error(message.error),
      );
    else job.resolve(message.value);
  } else if (message.kind === "present") appearance(message.dark);
  else if (message.kind === "event" && host) {
    changes.dispatchEvent(new CustomEvent("gateway", { detail: message }));
    refreshSessionWorkspace(host, true);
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
  const url = URL.parse(link.getAttribute("href"));
  if (url && (url.protocol === "https:" || url.protocol === "http:")) {
    event.preventDefault();
    post({ kind: "external", url: url.href });
  }
});
post({ kind: "ready" });
