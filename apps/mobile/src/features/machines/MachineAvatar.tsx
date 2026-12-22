import { deviceMonogram, type Device } from "@renaissancemind/client-runtime/state/device-manager";
import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../../components/EnvironmentAvatar";
import { AppText as Text } from "../../components/ui/AppText";

export function MachineAvatar({
  device,
  size = 22,
  labeled = false,
}: {
  device: Device;
  size?: number;
  labeled?: boolean;
}) {
  const avatar = useEnvironmentAvatar(device.id);
  if (avatar) return <EnvironmentAvatarIcon avatar={avatar} size={size} />;
  if (device.presentation.serverConfig?.environment.platform.os === "windows")
    return <EnvironmentAvatarIcon avatar={{ kind: "windows" }} size={size - 3} />;
  if (labeled) return null;
  return (
    <Text
      allowFontScaling={false}
      className="font-t3-bold text-foreground"
      style={{ fontSize: size * 0.56 }}
    >
      {deviceMonogram(device.label)}
    </Text>
  );
}
