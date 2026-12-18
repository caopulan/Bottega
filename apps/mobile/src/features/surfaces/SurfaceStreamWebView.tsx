import * as Haptics from "expo-haptics";
import { msg, useGT } from "gt-react-native";
import {
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import { Platform, View } from "react-native";
import { WebView } from "react-native-webview";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { m } from "../../i18n/messages";
import {
  surfaceStreamBaseUrl,
  surfaceStreamDocument,
  surfaceStreamMessage,
  type RemoteSurfaceStreamConfiguration,
  type RemoteSurfaceStreamStatus,
  type SurfaceStreamRef,
} from "./surface-stream-document";

type NativeSurfaceStreamBridge = {
  readonly ref?: Ref<SurfaceStreamRef>;
  readonly onUnauthorized: () => Promise<void>;
  readonly onInputConnected: (connected: boolean) => void;
};

export function SurfaceStreamWebView({
  ref,
  ...props
}: RemoteSurfaceStreamConfiguration & NativeSurfaceStreamBridge) {
  const [attempt, setAttempt] = useState(0);
  const processRetried = useRef(false);
  const configuration = JSON.stringify({
    access: props.access,
    sessionId: props.sessionId,
    viewerId: props.viewerId,
    interactive: props.interactive,
    colors: props.colors,
  } satisfies RemoteSurfaceStreamConfiguration);

  return (
    <SurfaceStreamDocumentView
      key={`${attempt}:${configuration}`}
      ref={ref}
      configuration={configuration}
      baseUrl={surfaceStreamBaseUrl(Platform.OS, props.access.httpBase)}
      background={props.colors.background}
      onUnauthorized={props.onUnauthorized}
      onInputConnected={props.onInputConnected}
      onRetry={() => {
        processRetried.current = false;
        setAttempt((current) => current + 1);
        void props.onUnauthorized();
      }}
      onStreaming={() => {
        processRetried.current = false;
      }}
      onRecoverProcess={() => {
        if (processRetried.current) return false;
        processRetried.current = true;
        setAttempt((current) => current + 1);
        void props.onUnauthorized();
        return true;
      }}
    />
  );
}

function SurfaceStreamDocumentView({
  ref,
  configuration,
  baseUrl,
  background,
  onUnauthorized,
  onInputConnected,
  onRetry,
  onStreaming,
  onRecoverProcess,
}: NativeSurfaceStreamBridge & {
  readonly configuration: string;
  readonly baseUrl: string;
  readonly background: string;
  readonly onRetry: () => void;
  readonly onStreaming: () => void;
  readonly onRecoverProcess: () => boolean;
}) {
  const webView = useRef<WebView<object>>(null);
  const gt = useGT();
  const active = useRef(false);
  const failed = useRef(false);
  const bootstrapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<RemoteSurfaceStreamStatus>("connecting");
  const [error, setError] = useState<string | null>(null);

  const clearBootstrapTimer = () => {
    if (bootstrapTimer.current === null) return;
    clearTimeout(bootstrapTimer.current);
    bootstrapTimer.current = null;
  };

  const fail = (message: string) => {
    if (!active.current || failed.current) return;
    failed.current = true;
    clearBootstrapTimer();
    onInputConnected(false);
    webView.current?.injectJavaScript("window.T3SurfaceStream?.stop(); true;");
    setError(message);
    setStatus("error");
  };

  const bootstrapTimedOut = useEffectEvent(() =>
    fail(m(msg("Remote surface viewer could not start. Reconnect to try again."))),
  );
  const resetInput = useEffectEvent(() => onInputConnected(false));

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- starts the bootstrap timeout and stops the WebView surface stream when this view unmounts
  useLayoutEffect(() => {
    active.current = true;
    resetInput();
    const view = webView.current;
    bootstrapTimer.current = setTimeout(bootstrapTimedOut, 15_000);
    return () => {
      if (bootstrapTimer.current !== null) clearTimeout(bootstrapTimer.current);
      bootstrapTimer.current = null;
      active.current = false;
      view?.injectJavaScript("window.T3SurfaceStream?.stop(); true;");
      resetInput();
    };
  }, []);

  const source = {
    html: surfaceStreamDocument(configuration, gt("Remote surface viewer stopped unexpectedly.")),
    baseUrl,
  };

  useImperativeHandle(ref, () => ({
    commitText: (text) => {
      webView.current?.injectJavaScript(
        `window.T3SurfaceStream?.commitText(${JSON.stringify(text)}); true;`,
      );
    },
    sendKey: (key, modifiers = []) => {
      webView.current?.injectJavaScript(
        `window.T3SurfaceStream?.sendKey(${JSON.stringify(key)}, ${JSON.stringify(modifiers)}); true;`,
      );
    },
    clipboardPaste: (text) => {
      webView.current?.injectJavaScript(
        `window.T3SurfaceStream?.clipboardPaste(${JSON.stringify(text)}); true;`,
      );
    },
    resetZoom: () => {
      webView.current?.injectJavaScript("window.T3SurfaceStream?.resetZoom(); true;");
    },
  }));

  const processTerminated = () => {
    if (!active.current || failed.current) return;
    onInputConnected(false);
    if (!onRecoverProcess()) {
      fail(m(msg("Remote surface viewer stopped. Reconnect to try again.")));
    }
  };

  return (
    <View className="flex-1" style={{ backgroundColor: background }}>
      <WebView<object>
        ref={webView}
        source={source}
        originWhitelist={["*"]}
        scrollEnabled={false}
        bounces={false}
        mixedContentMode="always"
        allowUniversalAccessFromFileURLs
        contentInsetAdjustmentBehavior="never"
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: background }}
        onError={() =>
          fail(m(msg("Remote surface viewer could not load. Reconnect to try again.")))
        }
        onHttpError={() =>
          fail(m(msg("Remote surface viewer could not load. Reconnect to try again.")))
        }
        onContentProcessDidTerminate={processTerminated}
        onRenderProcessGone={processTerminated}
        onShouldStartLoadWithRequest={(request) =>
          request.url === "about:blank" || request.url === source.baseUrl
        }
        onMessage={(event) => {
          if (!active.current || failed.current) return;
          const message = surfaceStreamMessage(event.nativeEvent.data);
          if (message?.type === "unauthorized") void onUnauthorized();
          else if (message?.type === "input") onInputConnected(message.connected);
          else if (message?.type === "retry") onRetry();
          else if (message?.type === "haptic")
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          else if (message?.type === "disconnected") {
            onInputConnected(false);
            if (!onRecoverProcess()) {
              fail(message.detail ?? m(msg("Remote surface stream failed.")));
            }
          } else if (message?.type === "status") {
            clearBootstrapTimer();
            if (message.status === "error") {
              fail(message.detail ?? m(msg("Remote surface stream failed.")));
            } else {
              setStatus(message.status);
              if (message.status === "streaming") onStreaming();
            }
          }
        }}
      />
      {status !== "streaming" ? (
        <View
          className="absolute inset-0 items-center justify-center gap-4 px-6"
          style={{ backgroundColor: background }}
        >
          {status === "connecting" ? <AppActivityIndicator colorClassName="accent-icon" /> : null}
          <AppText
            accessibilityLiveRegion="polite"
            className="text-center text-sm text-foreground-muted"
          >
            {status === "error" ? error : gt("Connecting to remote app…")}
          </AppText>
          {status === "error" ? (
            <View className="items-center">
              <Button label={gt("Reconnect")} tone="secondary" onPress={onRetry} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
