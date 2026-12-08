import type { EnvironmentId } from "@renaissancemind/contracts";
import { CHATGPT_USAGE_URL } from "@renaissancemind/shared/usageLimits";
import { collectExternalUsageLinks } from "@renaissancemind/shared/usageLimitsCopy";
import { T, useMessages, Var } from "gt-react-native";
import { use } from "react";
import { Pressable, View } from "react-native";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { AppText as Text } from "../../components/ui/AppText";
import { ProviderIcon } from "../../components/ProviderIcon";
import { environmentPresentations } from "../../state/presentation";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { useAtomValueWhileVisible } from "../home/home-route-visibility";

export function ChatGptUsageSummary({
  selectedEnvironmentIds,
}: {
  selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
}) {
  const presentations = useAtomValueWhileVisible(
    environmentPresentations.presentationsWithProvidersAtom,
    use(NativeWorkspaceTabActivityContext)?.active ?? true,
  );
  const m = useMessages();
  const selected =
    selectedEnvironmentIds === null
      ? presentations
      : new Map([...presentations].filter(([id]) => selectedEnvironmentIds.has(id)));
  const links = collectExternalUsageLinks(selected, m).filter(
    (link) => link.url === CHATGPT_USAGE_URL,
  );
  if (links.length === 0) return null;
  return (
    <View className="gap-1">
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-2">
          <ProviderIcon provider="codex" size={16} />
          <Text className="text-sm text-foreground">
            <T>ChatGPT shared usage</T>
          </Text>
        </View>
        <Pressable
          accessibilityRole="link"
          className="min-h-11 justify-center"
          onPress={() => void tryOpenExternalUrl(CHATGPT_USAGE_URL)}
        >
          <Text className="text-sm font-t3-medium text-primary">
            <T>Manage usage</T>
          </Text>
        </Pressable>
      </View>
      <Text className="text-xs text-foreground-muted">
        <T>
          <Var>{links.flatMap((link) => link.accounts).join(", ")}</Var>. Open ChatGPT with the
          account you connected.
        </T>
      </Text>
    </View>
  );
}
