import { tokenFlowDashboardMessage } from "@renaissancemind/client-runtime/state/token-flow";
import type { TokenFlowReport } from "@renaissancemind/contracts";
import { useGT, useLocale } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "~/hooks/useTheme";

const loadDashboard = () =>
  import("@renaissancemind/client-runtime/tokenFlowPanel/document.html?raw");

export function TokenFlowDashboard({
  report,
  onFailure,
}: {
  report: TokenFlowReport;
  onFailure: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState("");
  const [height, setHeight] = useState(0);
  const { resolvedTheme } = useTheme();
  const gt = useGT();
  const language = useLocale();
  const message = tokenFlowDashboardMessage(report, language, resolvedTheme === "dark");

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- load the offline chart bundle only while the dashboard is mounted
  useEffect(() => {
    let active = true;
    void loadDashboard().then(
      (asset) => {
        if (active) setHtml(asset.default);
      },
      () => {
        if (active) onFailure();
      },
    );
    const resize = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data: unknown = event.data;
      if (
        !data ||
        typeof data !== "object" ||
        !("kind" in data) ||
        data.kind !== "tokenFlowHeight" ||
        !("height" in data)
      )
        return;
      const next = data.height;
      if (typeof next === "number" && Number.isInteger(next) && next > 0 && next <= 16_384)
        setHeight(next);
      else onFailure();
    };
    window.addEventListener("message", resize);
    return () => {
      active = false;
      window.removeEventListener("message", resize);
    };
  }, [onFailure]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- refresh the sandbox in place to preserve its chart selections
  useEffect(() => {
    frame.current?.contentWindow?.postMessage(message, "*");
  }, [message]);

  return html ? (
    <iframe
      ref={frame}
      title={gt("Token Flow")}
      sandbox="allow-scripts"
      srcDoc={html}
      className="block w-full border-0"
      // Avoid visibility: hidden on a sandboxed cross-origin iframe: Chromium/Electron
      // render-throttles it and suppresses ResizeObserver before height is reported.
      style={{
        height: height || 400,
        opacity: height ? 1 : 0,
        pointerEvents: height ? undefined : "none",
      }}
      onLoad={(event) => event.currentTarget.contentWindow?.postMessage(message, "*")}
      onError={onFailure}
    />
  ) : null;
}
