import type { EnvironmentId } from "@t3tools/contracts";
import { readShowAiPageMessage, showAiPageMessage } from "@t3tools/shared/showAiPageLink";
import { useEffect, useState } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

type Item = { readonly id: string; readonly title: string };

function openPage(message: string) {
  const page = readShowAiPageMessage(message);
  if (!page) return;
  void Linking.openURL(page.url).catch(() => Alert.alert("Could not open ShowAI"));
}

export function MobileShowAiCard({ message }: { readonly message: string }) {
  const page = readShowAiPageMessage(message);
  if (!page) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => openPage(message)}
      className="min-h-10 rounded-lg border border-border bg-background px-3 py-2"
    >
      <Text className="text-xs text-foreground-muted">ShowAI</Text>
      <Text className="text-sm font-medium text-foreground">{page.title}</Text>
    </Pressable>
  );
}

export function ShowAiLibrarySheet(props: {
  readonly environmentId: EnvironmentId;
  readonly onClose: () => void;
  readonly onSend: (text: string) => Promise<boolean>;
}) {
  const load = useAtomCommand(serverEnvironment.showAiLibrary, { reportFailure: false });
  const [project, setProject] = useState<Item | null>(null);
  const [items, setItems] = useState<readonly Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const projectId = project?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loads the selected library from the paired host.
  useEffect(() => {
    let current = true;
    void load({ environmentId: props.environmentId, input: projectId ? { projectId } : {} }).then(
      (result) => {
        if (!current) return;
        if (result._tag === "Success") setItems(result.value.items);
        else setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [props.environmentId, projectId, load]);

  const select = (item: Item | null) => {
    setItems(null);
    setFailed(false);
    setProject(item);
  };

  return (
    <Modal
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={props.onClose}
      supportedOrientations={["portrait", "landscape-left", "landscape-right"]}
    >
      <SafeAreaView className="flex-1 bg-background">
        <View className="flex-row items-center justify-between gap-2 border-b border-border px-4 py-2">
          {project ? (
            <Pressable accessibilityRole="button" onPress={() => select(null)}>
              <Text className="py-2 text-sm font-medium text-foreground">Projects</Text>
            </Pressable>
          ) : null}
          <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
            {project?.title ?? "ShowAI"}
          </Text>
          <Pressable accessibilityRole="button" onPress={props.onClose}>
            <Text className="py-2 text-sm font-medium text-foreground">Done</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerClassName="p-4 gap-2">
          {failed ? (
            <Text accessibilityRole="alert" className="text-foreground">
              ShowAI is unavailable on this host.
            </Text>
          ) : null}
          {!failed && items === null ? (
            <Text className="text-foreground-muted">Loading ShowAI…</Text>
          ) : null}
          {items?.map((item) =>
            project ? (
              <View key={item.id} className="flex-row items-center gap-3">
                <View className="flex-1">
                  <MobileShowAiCard message={showAiPageMessage(project.id, item.id, item.title)} />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={"Send " + item.title}
                  disabled={sending}
                  className="py-3"
                  onPress={async () => {
                    setSending(true);
                    try {
                      if (await props.onSend(showAiPageMessage(project.id, item.id, item.title)))
                        props.onClose();
                      else Alert.alert("Could not send card");
                    } finally {
                      setSending(false);
                    }
                  }}
                >
                  <Text className="font-medium text-foreground">Send</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => select(item)}
                className="min-h-11 rounded-lg border border-border px-3 py-3"
              >
                <Text className="font-medium text-foreground">{item.title}</Text>
              </Pressable>
            ),
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
