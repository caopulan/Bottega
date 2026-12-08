import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { useAtomValue } from "@effect/atom-react";
import { type StaticScreenProps } from "@react-navigation/native";
import { offersOpenClawBots, type EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppTextInput } from "../../components/ui/AppText";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { Button } from "../../components/ui/Button";
import { useServerConfigs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { CollaborationDirectoryRows } from "./collaboration/CollaborationDirectoryRows";
import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectoryRows";
import { OpenClawBotMenu } from "./OpenClawBotMenu";
import { Notice } from "./openclaw/controls";
type Params = {
  environmentId: string;
  botId?: string;
  itemId?: string;
  fromChat?: boolean;
  view?:
    | "import"
    | "create"
    | "settings"
    | "memory"
    | "automation"
    | "files"
    | "items"
    | "connectors";
};

export function BotsScreen({ preferredEnvironment }: { preferredEnvironment?: string } = {}) {
  const gt = useGT();
  const configs = useServerConfigs();
  const { environments } = useEnvironments();
  const options = environments.filter((e) => offersOpenClawBots(configs.get(e.environmentId)));
  const [selected, setSelected] = useState<string | undefined>(preferredEnvironment);
  const env =
    options.find((e) => e.environmentId === selected)?.environmentId ?? options[0]?.environmentId;
  return (
    <ScreenScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-3 px-4 py-4"
    >
      {options.length > 1 && (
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
      )}
      {env ? (
        <Directory key={env} env={env} />
      ) : (
        <Notice text={gt("Connect to an environment that supports bots.")} />
      )}
    </ScreenScrollView>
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
          className="min-w-0 flex-1 rounded-lg border border-border p-3 text-foreground"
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
  return <BotsScreen preferredEnvironment={route.params.environmentId} />;
}
