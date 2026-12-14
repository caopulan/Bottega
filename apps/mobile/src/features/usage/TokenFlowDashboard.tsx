import { tokenFlowDashboardMessage } from "@renaissancemind/client-runtime/state/token-flow";
import type { TokenFlowReport } from "@renaissancemind/contracts";
import { Asset } from "expo-asset";
import { useGT, useLocale } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { WebView } from "react-native-webview";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

const dashboard = require("@renaissancemind/client-runtime/tokenFlowPanel/document.html");

export function TokenFlowDashboard({
  report,
  onFailure,
}: {
  report: TokenFlowReport;
  onFailure: () => void;
}) {
  const view = useRef<WebView<object>>(null);
  const [url, setUrl] = useState("");
  const [height, setHeight] = useState(0);
  const { themeAppearance } = useAppearancePreferences();
  const gt = useGT();
  const language = useLocale();
  const message = JSON.stringify(
    tokenFlowDashboardMessage(report, language, themeAppearance === "dark"),
  );

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- resolve the bundled offline WebView document
  useEffect(() => {
    let active = true;
    void Asset.fromModule(dashboard)
      .downloadAsync()
      .then(
        (asset) => {
          if (active) setUrl(asset.localUri ?? asset.uri);
        },
        () => {
          if (active) onFailure();
        },
      );
    return () => {
      active = false;
    };
  }, [onFailure]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- preserve the mounted dashboard while the report or appearance changes
  useEffect(() => {
    view.current?.postMessage(message);
  }, [message]);

  if (!url) return null;
  return (
    <WebView<object>
      ref={view}
      source={{ uri: url }}
      allowingReadAccessToURL={url}
      allowFileAccess
      accessibilityLabel={gt("Token Flow")}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) =>
        request.url === url || request.url === "about:blank"
      }
      style={{
        flex: 0,
        height: height || 400,
        backgroundColor: "transparent",
        opacity: height ? 1 : 0,
      }}
      containerStyle={{ flex: 0 }}
      scrollEnabled={false}
      automaticallyAdjustContentInsets={false}
      textZoom={100}
      onLoad={() => view.current?.postMessage(message)}
      onError={onFailure}
      onContentProcessDidTerminate={onFailure}
      onRenderProcessGone={onFailure}
      onMessage={(event) => {
        const next = Number(event.nativeEvent.data);
        if (Number.isInteger(next) && next > 0 && next <= 16_384) setHeight(next);
        else onFailure();
      }}
    />
  );
}
