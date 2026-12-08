import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useOpenClawNavigation } from "./openclaw/controls";

export function OpenClawBotMenu({
  env,
  sidebar = false,
}: {
  env: EnvironmentId;
  sidebar?: boolean;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const allowed = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const collaborate = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const { data } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  return (
    <Menu
      accessibilityRole="button"
      accessibilityLabel={gt("Bot actions")}
      title={gt("Bots")}
      actions={[
        {
          id: "new-agent",
          title: gt("New bot"),
          attributes: { disabled: !allowed || !data?.canCreateAgent },
        },
        {
          id: "new-room",
          title: gt("New bot room"),
          attributes: { disabled: !collaborate || !config?.openClawCollaboration },
        },
        {
          id: "gateway",
          title: gt("Gateway connection"),
          attributes: { disabled: !allowed && !data?.bindingId },
        },
      ]}
      onPressAction={({ nativeEvent: { event } }) => {
        if (event === "new-agent" || event === "new-room" || event === "gateway")
          go({ view: event });
      }}
    >
      <View className="size-11 items-center justify-center">
        <SymbolView
          name="plus"
          size={17}
          tintColorClassName={
            sidebar ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
          }
        />
      </View>
    </Menu>
  );
}
