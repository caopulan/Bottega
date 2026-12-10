import { useAtomValue } from "@effect/atom-react";
import {
  receivePanelMessage,
  type PanelMessage,
  type OpenClawPanelView,
} from "@renaissancemind/client-runtime/openClawPanel";
import { squashAtomCommandFailure } from "@renaissancemind/client-runtime/state/runtime";
import type { OpenClawPanelPage } from "@renaissancemind/contracts";
import { useGT, useLocale } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ensureLocalApi } from "~/localApi";
import { useTheme } from "~/hooks/useTheme";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { useStableCallback } from "~/hooks/useStableCallback";
import { resolveShortcutCommand } from "~/keybindings";
import { surfaceShortcutTargetsTypingContext } from "~/lib/surfaceShortcutKey";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { OpenClawJobsView } from "./OpenClawManagement";
import { ClawNotice, type AgentTarget } from "./shared";

const loadDocument = (files: boolean) =>
  files
    ? import("@renaissancemind/client-runtime/openClawPanel/files.html?raw")
    : import("@renaissancemind/client-runtime/openClawPanel/document.html?raw");

type Props = AgentTarget & {
  page: OpenClawPanelPage;
  scopes: readonly string[];
  sessionKey: string;
  openSession: (key: string, agentId: string) => void;
};

export function OpenClawDashboard(props: Props) {
  const { env, agent, page, scopes } = props;
  const gt = useGT();
  const language = useLocale();
  const { resolvedTheme } = useTheme();
  const input = page === "files" ? { ...agent, fileSession: props.sessionKey } : agent;
  const allowed = useAtomValue(
    serverEnvironment.openClawPanelRequest.permissionAtom(
      env,
      page === "files" ? { ...input, method: "sessions.files.list" } : input,
    ),
  );
  const query = useEnvironmentQuery(
    allowed ? serverEnvironment.openClawPanel({ environmentId: env, input }) : null,
  );
  const [attempt, setAttempt] = useState(0);
  if (!allowed || !query.data || query.error) {
    const error = allowed ? query.error : gt("Limited permissions");
    const refresh = error && allowed ? <RefreshPanelButton onClick={query.refresh} /> : null;
    return (
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {error && page === "automations" ? (
          <>
            <ClawNotice message={error} />
            <OpenClawJobsView env={env} agent={agent} scopes={scopes} headerAction={refresh} />
          </>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <ClawNotice message={error || gt("Loading…")} />
            {refresh}
          </div>
        )}
      </div>
    );
  }
  return (
    <PanelFrame
      key={JSON.stringify([
        env,
        agent.bindingId,
        agent.agentId,
        language,
        page === "files" ? props.sessionKey : null,
        query.data.generation,
        attempt,
      ])}
      {...props}
      state={query.data}
      language={language}
      dark={resolvedTheme === "dark"}
      retry={() => setAttempt(attempt + 1)}
    />
  );
}

function RefreshPanelButton({ onClick }: { onClick: () => void }) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={gt("Refresh")}
            onClick={onClick}
          />
        }
      >
        <RefreshCwIcon />
      </TooltipTrigger>
      <TooltipPopup>{gt("Refresh")}</TooltipPopup>
    </Tooltip>
  );
}

function PanelFrame({
  env,
  agent,
  state,
  page,
  sessionKey,
  openSession,
  language,
  dark,
  retry,
}: Props & {
  state: OpenClawPanelView;
  language: string;
  dark: boolean;
  retry: () => void;
}) {
  const gt = useGT();
  const frame = useRef<HTMLIFrameElement>(null);
  const base = useEnvironmentHttpBaseUrl(env);
  const transferScope = useRef<AbortController | null>(null);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const forwardPanelKey = useStableCallback((event: KeyboardEvent) => {
    const host = frame.current;
    if (event.defaultPrevented || event.isComposing || !host) return;
    const doc = host.contentDocument;
    if (doc?.URL !== "about:srcdoc") return;
    const action = resolveShortcutCommand(event, keybindings, {
      context: {
        rightPanelOpen: true,
        editableFocus: surfaceShortcutTargetsTypingContext(doc.activeElement),
      },
    });
    const dismiss =
      event.key === "Escape" &&
      host.closest('[role="dialog"]') &&
      !Array.from(doc.querySelectorAll('[aria-expanded="true"],[role="dialog"]')).some((el) =>
        el.checkVisibility(),
      );
    if (
      !dismiss &&
      action !== "rightPanel.new" &&
      action !== "rightPanel.close" &&
      action !== "rightPanel.toggle" &&
      action !== "rightPanel.toggleMaximized" &&
      action !== "workspace.focusNext" &&
      action !== "workspace.focusPrevious"
    )
      return;
    const forwarded = new KeyboardEvent("keydown", {
      key: event.key,
      code: event.code,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      repeat: event.repeat,
      bubbles: true,
      cancelable: true,
    });
    if (!host.dispatchEvent(forwarded)) event.preventDefault();
  });
  const files = page === "files";
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const execute = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const receive = useEffectEvent((event: MessageEvent<unknown>) => {
    const guest = frame.current?.contentWindow;
    if (
      !guest ||
      event.source !== guest ||
      event.origin !== location.origin ||
      frame.current?.contentDocument?.URL !== "about:srcdoc"
    )
      return;
    const send = (message: PanelMessage) => {
      if (frame.current?.contentWindow === guest) guest.postMessage(message, event.origin);
    };
    void receivePanelMessage(event.data, {
      send,
      init: {
        page,
        sessionKey,
        agentId: agent.agentId,
        ...(page === "files"
          ? { fileDraftScope: JSON.stringify([env, agent.bindingId, agent.agentId, sessionKey]) }
          : {}),
        language,
        dark,
        platform: "macos",
        hello: state.hello,
      },
      request: async (args) => {
        const result = await execute({
          environmentId: env,
          input: { ...agent, ...(page === "files" ? { fileSession: sessionKey } : {}), ...args },
        });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        return result.value;
      },
      openSession,
      ...(base && transferScope.current
        ? {
            fileTransfer: {
              base,
              fetch: window.fetch.bind(window),
              signal: transferScope.current.signal,
              save: async (url: string, filename: string) => {
                const link = document.createElement("a");
                link.href = url;
                link.download = filename;
                link.rel = "noreferrer";
                link.click();
              },
            },
          }
        : {}),
      openExternal: (url) =>
        void ensureLocalApi()
          .shell.openExternal(url)
          .catch((error: unknown) => setError(String(error))),
      onError: setError,
    }).catch((cause: unknown) => setError(String(cause)));
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- register the guest listener before loading its document
  useEffect(() => {
    const scope = new AbortController();
    transferScope.current = scope;
    window.addEventListener("message", receive, { signal: scope.signal });
    void loadDocument(files).then(
      ({ default: document }) => {
        if (!scope.signal.aborted) setHtml(document);
      },
      (cause: unknown) => {
        if (!scope.signal.aborted) setError(String(cause));
      },
    );
    return () => scope.abort();
  }, [files]);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- deliver Gateway events to the mounted OpenClaw document
  useEffect(() => {
    if (state.event) frame.current?.contentWindow?.postMessage(state.event, location.origin);
  }, [state.event]);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- update the local document when its selected page, conversation or theme changes
  useEffect(() => {
    frame.current?.contentWindow?.postMessage(
      { kind: "present", page, dark, sessionKey },
      location.origin,
    );
  }, [page, dark, sessionKey]);
  if (error)
    return (
      <div className="flex items-start justify-between gap-2 p-3">
        <ClawNotice message={error} />
        <RefreshPanelButton onClick={retry} />
      </div>
    );
  return html ? (
    <iframe
      ref={frame}
      title={gt("OpenClaw tools")}
      srcDoc={html}
      onLoad={(event) => {
        const doc = event.currentTarget.contentDocument;
        if (doc?.URL === "about:srcdoc")
          doc.defaultView?.addEventListener("keydown", forwardPanelKey);
      }}
      // The pinned Control UI script is hash-checked by its CSP. An opaque frame rasterizes Retina text at 1×.
      // oxlint-disable-next-line react/iframe-missing-sandbox -- this first-party document needs the parent device pixel ratio
      sandbox="allow-scripts allow-same-origin allow-downloads"
      className="min-h-0 w-full flex-1 border-0"
    />
  ) : (
    <ClawNotice message={gt("Loading…")} />
  );
}
