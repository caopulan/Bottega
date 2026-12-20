import { useNavigation } from "@react-navigation/native";
import type { EnvironmentId, OpenClawDirectory } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../../components/ui/Button";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";
import { loopbackUrlForDevice } from "../../browser/browserTabs";
import { Notice } from "./controls";

export function OpenClawConsole({
  env,
  directory,
}: {
  env: EnvironmentId;
  directory: typeof OpenClawDirectory.Type;
}) {
  const gt = useGT();
  const nav = useNavigation();
  const [error, setError] = useState("");
  const value = directory.publicConsoleUrl ?? directory.consoleUrl;
  if (!value) return null;
  const local = loopbackUrlForDevice(value);
  return (
    <View className="gap-1">
      <Button
        icon="safari"
        label={gt("Open OpenClaw console")}
        onPress={async () => {
          if (local) {
            nav.navigate("ThreadLocalPreview", { environmentId: env, url: local });
          } else if (!value.startsWith("https://") || !(await tryOpenExternalUrl(value)))
            setError(gt("Could not open the Gateway console."));
        }}
      />
      <Notice text={error} />
    </View>
  );
}
