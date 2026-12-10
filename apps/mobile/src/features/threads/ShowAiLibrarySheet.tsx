import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import type { ScopedThreadRef, ShowAiPageTarget } from "@renaissancemind/contracts";
import {
  showAiPageMessage,
  showAiPageUrl,
  type ShowAiCardTarget,
} from "@renaissancemind/shared/showAiPageLink";
import { useEffect, useState } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Menu } from "../../components/ui/Menu";
import { SymbolView } from "../../components/ui/AppSymbol";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

type Item = { readonly id: string; readonly title: string };

function useOpenShowAi(threadRef: ScopedThreadRef, onOpen?: () => void) {
  const navigation = useNavigation();
  const config = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const allowed = useAtomValue(
    serverEnvironment.showAiOpen.permissionAtom(threadRef.environmentId),
  );
  const command = useAtomCommand(serverEnvironment.showAiOpen, "open ShowAI");
  const supported = config?.environment.capabilities.showAiWorkbench === true;
  return {
    supported,
    panelAllowed: allowed && supported,
    open: async (page?: ShowAiPageTarget) => {
      const result = await command({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, ...(page && { page }) },
      });
      if (result._tag !== "Success") return;
      onOpen?.();
      navigation.navigate("ThreadBrowserPreview", { ...threadRef, tabId: result.value.tabId });
    },
  };
}

function MobileShowAiOpenButton({
  threadRef,
  label,
  onOpen,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly label: string;
  readonly onOpen?: () => void;
}) {
  const { open, panelAllowed } = useOpenShowAi(threadRef, onOpen);
  const [pending, setPending] = useState(false);
  if (!panelAllowed) return null;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={pending}
      className="min-h-10 justify-center px-3"
      onPress={() => {
        setPending(true);
        void open().finally(() => setPending(false));
      }}
    >
      <Text className="text-sm font-medium text-foreground">{label}</Text>
    </Pressable>
  );
}

export function MobileShowAiCard({
  page,
  threadRef,
  onOpen,
}: {
  readonly page: ShowAiCardTarget;
  readonly threadRef: ScopedThreadRef;
  readonly onOpen?: () => void;
}) {
  const gt = useGT();
  const { supported, panelAllowed, open } = useOpenShowAi(threadRef, onOpen);
  const desktopAllowed = useAtomValue(
    serverEnvironment.showAiOpenDesktop.permissionAtom(threadRef.environmentId),
  );
  const desktop = useAtomCommand(serverEnvironment.showAiOpenDesktop, "open in ShowAI");
  const [pending, setPending] = useState(false);
  const actions = [
    ...(panelAllowed ? [{ id: "panel", title: gt("Open in browser tab") }] : []),
    ...(desktopAllowed ? [{ id: "desktop", title: gt("Open in ShowAI") }] : []),
  ];
  const choose = async (destination: string) => {
    if (pending) return;
    const target = {
      projectId: page.projectId,
      pageId: page.pageId,
      ...(page.blockId && { blockId: page.blockId }),
    };
    let action: Promise<unknown>;
    if (destination === "panel" && panelAllowed) {
      action = open(target);
    } else if (destination === "desktop" && desktopAllowed) {
      action = supported
        ? desktop({ environmentId: threadRef.environmentId, input: target })
        : Linking.openURL(showAiPageUrl(page)).catch(() =>
            Alert.alert(gt("Could not open ShowAI")),
          );
    } else {
      return;
    }
    setPending(true);
    await action.finally(() => setPending(false));
  };
  const openLabel = gt("Open", { $context: "verb, opens a document" });
  return (
    <View className="min-w-0 flex-row items-center gap-1 rounded-lg border border-border bg-background px-1">
      <Pressable
        className="min-h-11 min-w-0 flex-1 justify-center px-2 py-2"
        accessibilityRole={actions.length ? "button" : "text"}
        disabled={pending || !actions.length}
        onPress={() => void choose(panelAllowed ? "panel" : "desktop")}
      >
        <Text className="text-sm font-medium text-foreground" numberOfLines={2}>
          {page.title}
        </Text>
        {page.breadcrumb?.length ? (
          <Text className="text-xs text-foreground-muted" numberOfLines={1}>
            {page.breadcrumb.join(" / ")}
          </Text>
        ) : null}
        {page.description ? (
          <Text className="text-xs text-foreground-muted" numberOfLines={2}>
            {page.description}
          </Text>
        ) : null}
      </Pressable>
      {actions.length > 0 ? (
        <Menu
          accessible
          accessibilityLabel={openLabel}
          accessibilityRole="button"
          actions={actions}
          onPressAction={({ nativeEvent }) => void choose(nativeEvent.event)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={openLabel}
            disabled={pending}
            className="min-h-11 flex-row items-center gap-1 px-2"
          >
            <Text className="text-sm font-medium text-foreground">{openLabel}</Text>
            <SymbolView
              name="chevron.down"
              size={12}
              tintColorClassName="accent-icon"
              type="monochrome"
            />
          </Pressable>
        </Menu>
      ) : null}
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
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- Loads the selected library from the paired host.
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
                    page={{ projectId: project.id, pageId: item.id, title: item.title }}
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
