import { useAtomValue } from "@effect/atom-react";
import {
  receivePanelMessage,
  type OpenClawPanelView,
  type PanelMessage,
} from "@t3tools/client-runtime/openClawPanel";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, OpenClawPanelPage } from "@t3tools/contracts";
import { Asset } from "expo-asset";
import { useGT, useLocale } from "gt-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { WebView } from "react-native-webview";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { OpenClawJobsView } from "./OpenClawJobs";
import { Loading, type AgentRef } from "./controls";

type Props = {
  env: EnvironmentId;
  target: AgentRef;
  page: OpenClawPanelPage;
  scopes: readonly string[];
  sessionKey: string;
  openSession: (key: string, agentId: string) => void;
};
const decodeMessage = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const panelAsset = require("@t3tools/client-runtime/openClawPanel/document.html");

export function OpenClawDashboard(props: Props) {
  const { env, target, page, scopes } = props;
  const gt = useGT();
  const language = useLocale();
  const { themeAppearance } = useAppearancePreferences();
  const allowed = useAtomValue(serverEnvironment.openClawPanelRequest.permissionAtom(env));
  const query = useEnvironmentQuery(
    allowed ? serverEnvironment.openClawPanel({ environmentId: env, input: target }) : null,
  );
  const [attempt, setAttempt] = useState(0);
  const error = allowed ? query.error : gt("Limited permissions");
  if (error && page === "automations")
    return (
      <ScrollView contentContainerClassName="gap-3 p-3">
        <Loading error={error} retry={query.refresh} />
        <OpenClawJobsView env={env} target={target} scopes={scopes} />
      </ScrollView>
    );
  if (error || !query.data)
    return (
      <View className="p-3">
        <Loading error={error} retry={query.refresh} />
      </View>
    );
  return (
    <PanelWebView
      key={JSON.stringify([
        env,
        target.bindingId,
        target.agentId,
        language,
        query.data.generation,
        attempt,
      ])}
      {...props}
      state={query.data}
      dark={themeAppearance === "dark"}
      language={language}
      retry={() => setAttempt(attempt + 1)}
    />
  );
}

function PanelWebView({
  env,
  target,
  page,
  sessionKey,
  state,
  dark,
  language,
  openSession,
  retry,
}: Props & {
  state: OpenClawPanelView;
  dark: boolean;
  language: string;
  retry: () => void;
}) {
  const gt = useGT();
  const view = useRef<WebView<object>>(null);
  const [documentUrl, setDocumentUrl] = useState("");
  const [error, setError] = useState("");
  const execute = useAtomCommand(serverEnvironment.openClawPanelRequest, { reportFailure: false });
  const send = useCallback((message: PanelMessage) => {
    view.current?.injectJavaScript(`window.t3OpenClawReceive?.(${JSON.stringify(message)});true;`);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load the packaged OpenClaw document when this WebView mounts
  useEffect(() => {
    const scope = new AbortController();
    void Asset.fromModule(panelAsset)
      .downloadAsync()
      .then(
        (asset) => {
          if (!scope.signal.aborted) setDocumentUrl(asset.localUri ?? asset.uri);
        },
        (cause: unknown) => {
          if (!scope.signal.aborted) setError(String(cause));
        },
      );
    return () => scope.abort();
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- forward live Gateway events into the local WebView
  useEffect(() => {
    if (state.event) send(state.event);
  }, [send, state.event]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- update the mounted WebView when the selected page, conversation or theme changes
  useEffect(() => {
    send({ kind: "present", page, dark, sessionKey });
  }, [send, page, dark, sessionKey]);
  if (error || !documentUrl)
    return (
      <View className="p-3">
        <Loading error={error || null} retry={retry} />
      </View>
    );
  return (
    <WebView<object>
      ref={view}
      source={{ uri: documentUrl }}
      allowingReadAccessToURL={documentUrl}
      allowFileAccess
      style={{ flex: 1 }}
      accessibilityLabel={gt("OpenClaw tools")}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      textZoom={100}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(request) =>
        request.url === documentUrl || request.url === "about:blank"
      }
      onContentProcessDidTerminate={retry}
      onRenderProcessGone={retry}
      onError={(event) => setError(event.nativeEvent.description)}
      onMessage={(event) => {
        const parsed = decodeMessage(event.nativeEvent.data);
        if (Option.isNone(parsed)) return;
        void receivePanelMessage(parsed.value, {
          send,
          init: {
            page,
            sessionKey,
            agentId: target.agentId,
            language,
            dark,
            platform: Platform.OS === "android" ? "android" : "ios",
            hello: state.hello,
          },
          request: async (args) => {
            const result = await execute({ environmentId: env, input: { ...target, ...args } });
            if (result._tag === "Failure") throw squashAtomCommandFailure(result);
            return result.value;
          },
          onError: setError,
          openSession,
          openExternal: (url) => void tryOpenExternalUrl(url),
        }).catch((cause: unknown) => setError(String(cause)));
      }}
    />
  );
}
