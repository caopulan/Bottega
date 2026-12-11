import { resolveEnvironmentMachineKind, type EnvironmentId } from "@renaissancemind/contracts";
import { View } from "react-native";

import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../../components/EnvironmentAvatar";
import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { useEnvironmentPresentation } from "../../state/presentation";

export function BotHostIcon({
  env,
  label,
  drawer = false,
}: {
  env: EnvironmentId;
  label?: string;
  drawer?: boolean;
}) {
  const { presentation } = useEnvironmentPresentation(env);
  const avatar = useEnvironmentAvatar(env);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? presentation?.entry.target.label ?? env}
      className="size-3.5 shrink-0 items-center justify-center"
    >
      {avatar ? (
        <EnvironmentAvatarIcon avatar={avatar} size={14} />
      ) : (
        <EnvironmentMachineSymbol
          kind={resolveEnvironmentMachineKind(presentation?.serverConfig ?? null)}
          size={14}
          tintColorClassName={drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"}
        />
      )}
    </View>
  );
}
