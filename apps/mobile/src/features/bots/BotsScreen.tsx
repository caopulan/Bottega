import { useAtomValue } from "@effect/atom-react";
import {
  openClawEnvironmentLabel,
  preferredOpenClawEnvironmentId,
} from "@renaissancemind/client-runtime/openClawChat";
import { offersOpenClawBots, type EnvironmentId } from "@renaissancemind/contracts";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";
import { AppBar } from "../../components/ui/AppBar";
import { AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useContentBottomInset, useContentTopInset } from "../../components/ui/useBarInset";
import { useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { OpenClawBotMenu } from "./OpenClawBotMenu";
import { useConfiguredOpenClawHosts } from "./BotSidebar";
import { CollaborationDirectoryRows } from "./collaboration/CollaborationDirectoryRows";
import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectoryRows";
import { Notice } from "./openclaw/controls";

type Params = {
  environmentId: string;
};

export function BotsScreen({
  preferredEnvironment,
  workspace = true,
}: {
  preferredEnvironment?: string;
  workspace?: boolean;
} = {}) {
  const gt = useGT();
  const nav = useNavigation();
  const topInset = useContentTopInset() + 16;
  const bottomInset = useContentBottomInset() + 24;
  const configs = useServerConfigs();
  const { environments } = useEnvironments();
  const options = environments.filter((e) => offersOpenClawBots(configs.get(e.environmentId)));
  const optionIds = options.map((e) => e.environmentId);
  const configured = useConfiguredOpenClawHosts(optionIds);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const env = preferredOpenClawEnvironmentId({
    ids: optionIds,
    explicit: selected,
    candidates: [preferredEnvironment],
    isConfigured: (id) => configured.includes(id),
  });

  const content = (
    <ScreenScrollView
      automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior={workspace ? "automatic" : "never"}
      contentContainerClassName="gap-3 px-4 py-4"
      contentContainerStyle={
        workspace ? undefined : { paddingTop: topInset, paddingBottom: bottomInset }
      }
    >
      {options.length > 1 && env ? (
        options.length <= 4 ? (
          <SegmentedControl
            variant="card"
            size="compact"
            options={options.map((e) => ({
              value: String(e.environmentId),
              label: openClawEnvironmentLabel(e, options),
            }))}
            selected={String(env)}
            onSelect={setSelected}
          />
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {options.map((e) => (
              <Button
                key={e.environmentId}
                size="compact"
                tone={env === e.environmentId ? "primary" : "secondary"}
                label={openClawEnvironmentLabel(e, options)}
                onPress={() => setSelected(e.environmentId)}
              />
            ))}
          </View>
        )
      ) : null}
      {env ? (
        <Directory key={env} env={env} />
      ) : (
        <Notice text={gt("Connect to an environment that supports bots.")} />
      )}
    </ScreenScrollView>
  );

  if (workspace) return content;

  return (
    <View className="flex-1 bg-screen">
      <AppBar title={gt("Bots")} onBack={() => nav.goBack()} />
      {content}
    </View>
  );
}

function Directory({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  return (
    <>
      <View className="flex-row items-center gap-2">
        <AppTextInput
          accessibilityLabel={gt("Search bots")}
          placeholder={gt("Search bots")}
          value={query}
          onChangeText={setQuery}
          className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-grouped-card px-3.5 py-2.5 text-base text-foreground"
        />
        <OpenClawBotMenu env={env} />
      </View>
      {!archived && <OpenClawDirectoryRows env={env} query={query} />}
      {config?.openClawCollaboration && (
        <>
          <Button
            size="compact"
            label={archived ? gt("Active rooms") : gt("Archived rooms")}
            onPress={() => setArchived(!archived)}
          />
          <CollaborationDirectoryRows env={env} query={query} archived={archived} />
        </>
      )}
    </>
  );
}

export function BotWorkspaceScreen({ route }: StaticScreenProps<Params>) {
  return <BotsScreen preferredEnvironment={route.params.environmentId} workspace={false} />;
}
