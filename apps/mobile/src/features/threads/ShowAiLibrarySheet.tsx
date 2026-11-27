import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import type { ScopedThreadRef, ShowAiPageTarget } from "@t3tools/contracts";
import { readShowAiPageMessage, showAiPageMessage } from "@t3tools/shared/showAiPageLink";
import { useEffect, useState } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

type Item = { readonly id: string; readonly title: string };

export function MobileShowAiOpenButton({
  threadRef,
  page,
  label,
  onOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly page?: ShowAiPageTarget;
  readonly label: string;
  readonly onOpen?: (() => void) | undefined;
}) {
  const navigation = useNavigation();
  const allowed = useAtomValue(
    serverEnvironment.showAiOpen.permissionAtom(threadRef.environmentId),
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const open = useAtomCommand(serverEnvironment.showAiOpen, "open ShowAI");
  const [pending, setPending] = useState(false);
  if (!allowed || !config?.environment.capabilities.showAiWorkbench) return null;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={pending}
      className="min-h-10 justify-center px-3"
      onPress={async () => {
        setPending(true);
        const result = await open({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, ...(page ? { page } : {}) },
        }).finally(() => setPending(false));
        if (result._tag !== "Success") return;
        onOpen?.();
        navigation.navigate("ThreadBrowserPreview", { ...threadRef, tabId: result.value.tabId });
      }}
    >
      <Text className="text-sm font-medium text-foreground">{label}</Text>
    </Pressable>
  );
}

export function MobileShowAiCard({
  message,
  threadRef,
  onOpen,
}: {
  readonly message: string;
  readonly threadRef: ScopedThreadRef;
  readonly onOpen?: () => void;
}) {
  const gt = useGT();
  const page = readShowAiPageMessage(message);
  const config = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const allowed = useAtomValue(
    serverEnvironment.showAiOpenDesktop.permissionAtom(threadRef.environmentId),
  );
  const desktop = useAtomCommand(serverEnvironment.showAiOpenDesktop, "open in ShowAI");
  if (!page) return null;
  return (
    <View className="rounded-lg border border-border bg-background">
      <Text className="px-3 pt-2 text-sm font-medium text-foreground">{page.title}</Text>
      <View className="flex-row flex-wrap">
        <MobileShowAiOpenButton
          threadRef={threadRef}
          page={page}
          label={gt("Open in browser tab")}
          onOpen={onOpen}
        />
        {allowed && (
          <Pressable
            accessibilityRole="button"
            className="min-h-10 justify-center px-3"
            onPress={() => {
              if (config?.environment.capabilities.showAiWorkbench) {
                void desktop({ environmentId: threadRef.environmentId, input: page });
              } else {
                void Linking.openURL(page.url).catch(() =>
                  Alert.alert(gt("Could not open ShowAI")),
                );
              }
            }}
          >
            <Text className="text-sm text-foreground">{gt("Open in ShowAI")}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function ShowAiLibrarySheet(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
  readonly onSend: (text: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const load = useAtomCommand(serverEnvironment.showAiLibrary, { reportFailure: false });
  const [project, setProject] = useState<Item | null>(null);
  const [items, setItems] = useState<readonly Item[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const projectId = project?.id;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loads the selected library from the paired host.
  useEffect(() => {
    let current = true;
    void load({
      environmentId: props.threadRef.environmentId,
      input: projectId ? { projectId } : {},
    }).then((result) => {
      if (!current) return;
      if (result._tag === "Success") setItems(result.value.items);
      else setFailed(true);
    });
    return () => {
      current = false;
    };
  }, [props.threadRef.environmentId, projectId, load]);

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
              <Text className="py-2 text-sm font-medium text-foreground">{gt("Projects")}</Text>
            </Pressable>
          ) : null}
          <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
            {project?.title ?? "ShowAI"}
          </Text>
          <Pressable accessibilityRole="button" onPress={props.onClose}>
            <Text className="py-2 text-sm font-medium text-foreground">{gt("Done")}</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerClassName="p-4 gap-2">
          <MobileShowAiOpenButton
            threadRef={props.threadRef}
            label={gt("Open workbench")}
            onOpen={props.onClose}
          />
          {failed ? (
            <Text accessibilityRole="alert" className="text-foreground">
              {gt("Could not open ShowAI")}
            </Text>
          ) : null}
          {!failed && items === null ? (
            <Text className="text-foreground-muted">{gt("Loading…")}</Text>
          ) : null}
          {items?.map((item) =>
            project ? (
              <View key={item.id} className="flex-row items-center gap-3">
                <View className="flex-1">
                  <MobileShowAiCard
                    threadRef={props.threadRef}
                    onOpen={props.onClose}
                    message={showAiPageMessage(project.id, item.id, item.title)}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt("Send {title} card", { title: item.title })}
                  disabled={sending}
                  className="py-3"
                  onPress={async () => {
                    setSending(true);
                    const sent = await props
                      .onSend(showAiPageMessage(project.id, item.id, item.title))
                      .finally(() => setSending(false));
                    if (sent) props.onClose();
                    else Alert.alert(gt("Could not send card"));
                  }}
                >
                  <Text className="font-medium text-foreground">{gt("Send")}</Text>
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
