import { T, useGT } from "gt-react-native";
import { SheetHeader } from "../../../components/ui/SheetHeader";
import { useNavigation } from "@react-navigation/native";
import { ScrollView, View } from "react-native";
import { tryOpenExternalUrl } from "../../../lib/openExternalUrl";

import { AppText as Text } from "../../../components/ui/AppText";

export function SettingsLegalDocumentRouteScreen({
  documentName,
}: {
  readonly documentName: string;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  return (
    <View className="flex-1 bg-sheet">
      <SheetHeader
        title={documentName}
        accessibilityLabel={gt("Close legal document")}
        onClose={() => navigation.goBack()}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 py-6"
      >
        <Text className="text-base leading-6 text-foreground">
          <T>
            Your Bottega server stores projects, threads and settings on the machine that hosts it.
            Connecting a phone or browser lets that client access data authorized by your server.
            The host operator controls access, backups and retention.
          </T>
        </Text>
        <Text className="text-base leading-6 text-foreground">
          <T>
            When you send a prompt, the selected agent and its provider process the prompt,
            attachments and tool results under their own terms. Features you configure, including
            remote connections, external integrations and push notifications, may send data to the
            corresponding services. Review the providers and endpoints configured on your host
            before sharing sensitive material.
          </T>
        </Text>
        <Text className="text-base leading-6 text-foreground">
          <T>Report security issues through the project security policy.</T>
        </Text>
        <Text
          className="text-base leading-6 text-accent-foreground underline"
          onPress={() =>
            void tryOpenExternalUrl("https://github.com/caopulan/bottega/blob/main/SECURITY.md")
          }
        >
          <T>View the security policy</T>
        </Text>
      </ScrollView>
    </View>
  );
}
