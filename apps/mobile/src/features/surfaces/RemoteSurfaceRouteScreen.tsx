import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { squashAtomCommandFailure } from "@renaissancemind/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  RemoteSurfaceSessionId,
  ThreadId,
  type RemoteSurfaceCatalog,
  type RemoteSurfacePeerNode,
  type RemoteSurfacePermissionKind,
  type RemoteSurfaceSession,
  type RemoteSurfaceTailRemoteAction,
  type RemoteSurfaceTarget,
} from "@renaissancemind/contracts";
import { useIsFocused, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Accelerometer } from "expo-sensors";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ControlPill } from "../../components/ui/ControlPill";
import * as Dialog from "../../components/ui/Dialog";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { Menu } from "../../components/ui/Menu";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";
import { SheetCloseButton } from "../../components/ui/SheetHeader";
import { m } from "../../i18n/messages";
import { useAppForeground, useAppForegroundWithGrace } from "../../lib/appState";
import { useHardwareBack } from "../../lib/backHandler";
import { deriveBottomControlInsets } from "../../lib/reserved-regions";
import { uuidv4 } from "../../lib/uuid";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { remoteSurfaceEnvironment, useRemoteSurfaceStreamAccess } from "../../state/remoteSurfaces";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { createShakeDetector } from "../devices/shakeDetector";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import type { SurfaceStreamRef } from "./surface-stream-document";
import { SurfaceStreamWebView } from "./SurfaceStreamWebView";

const OVERLAY_ENTERING = FadeIn.duration(160).reduceMotion(ReduceMotion.System);
const OVERLAY_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

type RemoteSurfaceRouteScreenProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly sessionId?: string;
  readonly targetEnvironmentId?: string;
  readonly threadId?: string;
}>;

export function RemoteSurfaceRouteScreen({ route }: RemoteSurfaceRouteScreenProps) {
  const navigation = useNavigation();
  const onClose = () => navigation.goBack();
  const rawEnvironmentId = route.params.environmentId;
  const isBlankLink = rawEnvironmentId.trim().length === 0;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- pops a deep-linked route with a blank environment id off the navigator
  useEffect(() => {
    if (isBlankLink) onClose();
  }, [isBlankLink, onClose]);
  if (isBlankLink) return null;

  return (
    <RemoteSurfaceScreen
      environmentId={EnvironmentId.make(rawEnvironmentId)}
      initialSessionId={
        route.params.sessionId && route.params.sessionId.trim().length > 0
          ? RemoteSurfaceSessionId.make(route.params.sessionId)
          : null
      }
      initialTargetEnvironmentId={
        route.params.targetEnvironmentId && route.params.targetEnvironmentId.trim().length > 0
          ? EnvironmentId.make(route.params.targetEnvironmentId)
          : null
      }
      threadId={
        route.params.threadId && route.params.threadId.trim().length > 0
          ? ThreadId.make(route.params.threadId)
          : null
      }
      onClose={onClose}
    />
  );
}

function RemoteSurfaceScreen({
  environmentId,
  initialSessionId,
  initialTargetEnvironmentId,
  threadId,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly initialSessionId: RemoteSurfaceSessionId | null;
  readonly initialTargetEnvironmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const handleBounds = deriveBottomControlInsets(useNativeColumnLayoutMetrics());
  const { themeVariables } = useAppearancePreferences();
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const streamForeground = useAppForegroundWithGrace();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);

  const [selectedSessionId, setSelectedSessionId] = useState<RemoteSurfaceSessionId | null>(
    initialSessionId,
  );
  const [launcherOpen, setLauncherOpen] = useState(initialSessionId === null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [keyboardBarVisible, setKeyboardBarVisible] = useState(false);
  const [inputText, setInputText] = useState("");
  const [inputConnected, setInputConnected] = useState(false);
  const [streamAttempt, setStreamAttempt] = useState(0);
  const [closingSession, setClosingSession] = useState(false);

  const streamRef = useRef<SurfaceStreamRef>(null);
  const state = useEnvironmentQuery(remoteSurfaceEnvironment.state({ environmentId, input: {} }));
  const selectWindow = useAtomCommand(remoteSurfaceEnvironment.selectWindow, {
    reportFailure: false,
  });
  const closeSurface = useAtomCommand(remoteSurfaceEnvironment.close, { reportFailure: false });

  const sessions = (state.data?.sessions ?? []).filter(
    (session) => session.status !== "ended" && session.status !== "failed",
  );
  const activeSession =
    (selectedSessionId !== null
      ? sessions.find((session) => session.sessionId === selectedSessionId)
      : undefined) ?? (launcherOpen ? undefined : sessions[0]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- subscribes to Accelerometer while focused to toggle controls on device shake
  useEffect(() => {
    if (!focused || !foreground || !activeSession || launcherOpen) return;
    const shaken = createShakeDetector();
    Accelerometer.setUpdateInterval(50);
    const subscription = Accelerometer.addListener((sample) => {
      if (!shaken({ ...sample, timestamp: sample.timestamp * 1000 })) return;
      void Haptics.selectionAsync();
      setControlsVisible((visible) => !visible);
    });
    return () => subscription.remove();
  }, [focused, foreground, activeSession, launcherOpen]);

  useHardwareBack(!controlsVisible || (launcherOpen && activeSession !== undefined), () => {
    if (!controlsVisible) {
      setControlsVisible(true);
      return true;
    }
    if (launcherOpen && activeSession !== undefined) {
      setLauncherOpen(false);
      return true;
    }
    return false;
  });

  const handleStopSession = async (session: RemoteSurfaceSession) => {
    if (closingSession) return;
    setClosingSession(true);
    const result = await closeSurface({
      environmentId,
      input: { sessionId: session.sessionId },
    });
    setClosingSession(false);
    if (result._tag === "Failure") {
      Dialog.alert(
        m(msg("Could not stop remote session")),
        errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
          gt("Try stopping the session again."),
      );
      return;
    }
    if (selectedSessionId === session.sessionId) {
      const remaining = sessions.filter((entry) => entry.sessionId !== session.sessionId);
      setSelectedSessionId(remaining[0]?.sessionId ?? null);
      if (remaining.length === 0) setLauncherOpen(true);
    }
  };

  const handlePasteFromClipboard = async () => {
    const copied = await Clipboard.getStringAsync();
    if (copied.length > 0) {
      streamRef.current?.clipboardPaste(copied);
      void Haptics.selectionAsync();
    }
  };

  const handleCommitInput = () => {
    if (inputText.length === 0) {
      streamRef.current?.sendKey("Enter");
      return;
    }
    streamRef.current?.commitText(inputText);
    setInputText("");
  };

  if (launcherOpen || !activeSession) {
    return (
      <RemoteSurfaceLauncher
        environmentId={environmentId}
        initialTargetEnvironmentId={initialTargetEnvironmentId}
        threadId={threadId}
        sessions={sessions}
        canOperate={canOperate}
        hasActiveSession={activeSession !== undefined}
        onSelectSession={(sessionId) => {
          setSelectedSessionId(sessionId);
          setLauncherOpen(false);
        }}
        onStopSession={(session) => void handleStopSession(session)}
        onBackToSession={() => setLauncherOpen(false)}
        onClose={onClose}
      />
    );
  }

  const interactive = canOperate && !activeSession.viewOnly;
  const menuItems: AppBarMenuItem[] = [
    ...(sessions.length > 1
      ? [
          {
            id: "sessions",
            title: gt("Open surfaces"),
            inline: true,
            items: sessions.map((session) => ({
              id: `session:${session.sessionId}`,
              title: session.title,
              subtitle: session.targetEnvironmentLabel,
              selected: session.sessionId === activeSession.sessionId,
              onPress: () => setSelectedSessionId(session.sessionId),
            })),
          },
        ]
      : []),
    ...(activeSession.target.kind === "app" && activeSession.windows.length >= 1
      ? [
          {
            id: "windows",
            title: gt("Windows"),
            inline: true,
            items: [
              {
                id: "win:all-app",
                title: gt("App + Menus"),
                selected: activeSession.activeWindowId === null,
                onPress: () => {
                  void selectWindow({
                    environmentId,
                    input: {
                      sessionId: activeSession.sessionId,
                      windowId: null,
                    },
                  });
                },
              },
              ...activeSession.windows.map((win) => ({
                id: `win:${win.windowId}`,
                title: win.title || win.appName,
                selected: win.windowId === activeSession.activeWindowId,
                onPress: () => {
                  void selectWindow({
                    environmentId,
                    input: {
                      sessionId: activeSession.sessionId,
                      windowId: win.windowId,
                    },
                  });
                },
              })),
            ],
          },
        ]
      : []),
    {
      id: "open-another",
      title: gt("Open another app or screen…"),
      icon: "square.grid.2x2",
      onPress: () => setLauncherOpen(true),
    },
    {
      id: "reset-zoom",
      title: gt("Reset zoom"),
      icon: "arrow.down.right.and.arrow.up.left",
      onPress: () => streamRef.current?.resetZoom(),
    },
    {
      id: "reload",
      title: gt("Reload stream"),
      icon: "arrow.clockwise",
      onPress: () => {
        setInputConnected(false);
        setStreamAttempt((attempt) => attempt + 1);
      },
    },
    ...(canOperate
      ? [
          {
            id: "stop-session",
            title: closingSession ? gt("Stopping…") : gt("Stop remote session"),
            icon: "stop.fill" as const,
            destructive: true,
            disabled: closingSession,
            onPress: () => void handleStopSession(activeSession),
          },
        ]
      : []),
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
      style={{ backgroundColor: themeVariables["--color-sheet-solid"] }}
    >
      <View className="flex-1">
        {focused && streamForeground.live ? (
          <OpenSurfaceStream
            key={`${activeSession.sessionId}:${streamAttempt}:${streamForeground.generation}`}
            environmentId={environmentId}
            session={activeSession}
            interactive={interactive}
            streamRef={streamRef}
            onInputConnected={(connected) => {
              setInputConnected(connected);
              if (!connected) setControlsVisible(true);
            }}
          />
        ) : (
          <View className="flex-1 items-center justify-center">
            <AppActivityIndicator color={themeVariables["--color-icon"]} />
          </View>
        )}

        {controlsVisible ? (
          <Animated.View
            entering={OVERLAY_ENTERING}
            exiting={OVERLAY_EXITING}
            pointerEvents="box-none"
            className="absolute inset-x-0 top-0"
          >
            <View className="px-3" style={{ paddingTop: Math.max(insets.top, 12) }}>
              <GlassSurface className="flex-row items-center gap-1 p-1">
                <SheetCloseButton
                  accessibilityLabel={gt("Close remote surface")}
                  onClose={onClose}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt("Switch remote app or screen")}
                  onPress={() => setLauncherOpen(true)}
                  className="min-w-0 flex-1 px-2 py-1"
                >
                  <AppText numberOfLines={1} className="text-center font-t3-medium text-sm">
                    {activeSession.title}
                  </AppText>
                  <AppText numberOfLines={1} className="text-center text-xs text-foreground-muted">
                    {activeSession.targetEnvironmentLabel}
                  </AppText>
                </Pressable>
                {interactive ? (
                  <ControlPill
                    accessibilityLabel={gt("Toggle keyboard bar")}
                    icon="keyboard"
                    disabled={!inputConnected}
                    onPress={() => setKeyboardBarVisible((visible) => !visible)}
                  />
                ) : null}
                <ControlPill
                  accessibilityLabel={gt("Hide remote controls")}
                  icon="chevron.up"
                  onPress={() => setControlsVisible(false)}
                />
                <Menu
                  actions={menuActionsFromAppBarItems(menuItems)}
                  isAnchoredToRight
                  title={gt("Remote surface options")}
                  onPressAction={({ nativeEvent }) => {
                    const action = findAppBarMenuItem(menuItems, nativeEvent.event);
                    if (action && !action.disabled) action.onPress();
                  }}
                >
                  <ControlPill icon="ellipsis" accessibilityLabel={gt("Remote surface options")} />
                </Menu>
              </GlassSurface>
            </View>
          </Animated.View>
        ) : (
          <View
            pointerEvents="box-none"
            className="absolute self-center"
            style={{
              top: Math.max(insets.top, 12),
              transform: [{ translateX: (handleBounds.left - handleBounds.right) / 2 }],
            }}
          >
            <GlassSurface className="flex-row items-center gap-1 p-1">
              <SheetCloseButton accessibilityLabel={gt("Close remote surface")} onClose={onClose} />
              <ControlPill
                accessibilityLabel={gt("Show remote controls")}
                icon="chevron.down"
                onPress={() => setControlsVisible(true)}
              />
            </GlassSurface>
          </View>
        )}
      </View>

      {interactive && keyboardBarVisible ? (
        <View
          className="gap-2 border-t border-subtle-strong bg-sheet px-3 pt-2"
          style={{ paddingBottom: Math.max(insets.bottom, 10) }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerClassName="flex-row items-center gap-1.5"
          >
            <QuickKeyPill label="Esc" onPress={() => streamRef.current?.sendKey("Escape")} />
            <QuickKeyPill label="Tab" onPress={() => streamRef.current?.sendKey("Tab")} />
            <QuickKeyPill label="⌘C" onPress={() => streamRef.current?.sendKey("c", ["meta"])} />
            <QuickKeyPill label="⌘V" onPress={() => void handlePasteFromClipboard()} />
            <QuickKeyPill label="⌘A" onPress={() => streamRef.current?.sendKey("a", ["meta"])} />
            <QuickKeyPill label="⌘Z" onPress={() => streamRef.current?.sendKey("z", ["meta"])} />
            <QuickKeyPill label="⌫" onPress={() => streamRef.current?.sendKey("Backspace")} />
            <QuickKeyPill label="⏎" onPress={() => streamRef.current?.sendKey("Enter")} />
          </ScrollView>
          <View className="flex-row items-center gap-2">
            <TextInput
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={handleCommitInput}
              placeholder={gt("Type or dictate text to send…")}
              placeholderTextColor={themeVariables["--color-foreground-muted"]}
              returnKeyType="send"
              autoCapitalize="none"
              autoCorrect={false}
              className="flex-1 rounded-xl border border-subtle-strong bg-subtle px-3 py-2 text-sm text-foreground"
            />
            <Button label={gt("Send")} tone="primary" onPress={handleCommitInput} />
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function QuickKeyPill(props: { readonly label: string; readonly onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        void Haptics.selectionAsync();
        props.onPress();
      }}
      className="rounded-lg border border-subtle-strong bg-subtle px-2.5 py-1.5"
    >
      <AppText className="font-mono text-xs font-t3-medium text-foreground">{props.label}</AppText>
    </Pressable>
  );
}

function OpenSurfaceStream({
  environmentId,
  session,
  interactive,
  streamRef,
  onInputConnected,
}: {
  readonly environmentId: EnvironmentId;
  readonly session: RemoteSurfaceSession;
  readonly interactive: boolean;
  readonly streamRef: RefObject<SurfaceStreamRef | null>;
  readonly onInputConnected: (connected: boolean) => void;
}) {
  const { themeVariables } = useAppearancePreferences();
  const gt = useGT();
  const [viewer] = useState(uuidv4);
  const { access, error, refresh } = useRemoteSurfaceStreamAccess(environmentId, viewer);
  const onUnauthorized = async () => refresh();

  return access ? (
    <SurfaceStreamWebView
      ref={streamRef}
      access={access}
      sessionId={session.sessionId}
      viewerId={viewer}
      interactive={interactive}
      colors={{
        background: themeVariables["--color-sheet-solid"],
        foreground: themeVariables["--color-foreground"],
      }}
      onUnauthorized={onUnauthorized}
      onInputConnected={onInputConnected}
    />
  ) : (
    <View className="flex-1 items-center justify-center gap-4 px-6">
      {error ? (
        <>
          <AppText selectable className="text-center text-sm text-foreground-muted">
            {error}
          </AppText>
          <View className="items-center">
            <Button label={gt("Retry")} tone="secondary" onPress={refresh} />
          </View>
        </>
      ) : (
        <>
          <AppActivityIndicator color={themeVariables["--color-icon"]} />
          <AppText className="text-sm text-foreground-muted">
            <T>Connecting to remote app…</T>
          </AppText>
        </>
      )}
    </View>
  );
}

function RemoteSurfaceLauncher(props: {
  readonly environmentId: EnvironmentId;
  readonly initialTargetEnvironmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
  readonly sessions: ReadonlyArray<RemoteSurfaceSession>;
  readonly canOperate: boolean;
  readonly hasActiveSession: boolean;
  readonly onSelectSession: (sessionId: RemoteSurfaceSessionId) => void;
  readonly onStopSession: (session: RemoteSurfaceSession) => void;
  readonly onBackToSession: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const { themeVariables } = useAppearancePreferences();
  const { presentationById } = useEnvironments();
  const hostLabel =
    presentationById.get(props.environmentId)?.entry.target.label ?? gt("This machine");

  const [targetEnvironmentId, setTargetEnvironmentId] = useState<EnvironmentId>(
    props.initialTargetEnvironmentId ?? props.environmentId,
  );
  const [query, setQuery] = useState("");
  const [peers, setPeers] = useState<ReadonlyArray<RemoteSurfacePeerNode>>([]);
  const [catalog, setCatalog] = useState<RemoteSurfaceCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [tailRemoteBusy, setTailRemoteBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPeers = useAtomCommand(remoteSurfaceEnvironment.peers, { reportFailure: false });
  const fetchCatalog = useAtomCommand(remoteSurfaceEnvironment.catalog, { reportFailure: false });
  const openSurface = useAtomCommand(remoteSurfaceEnvironment.open, { reportFailure: false });
  const tailRemoteCmd = useAtomCommand(remoteSurfaceEnvironment.tailRemote, {
    reportFailure: false,
  });
  const requestPermission = useAtomCommand(remoteSurfaceEnvironment.requestPermission, {
    reportFailure: false,
  });

  const fetchPeersAndCatalog = useEffectEvent((selectedEnvId: EnvironmentId) =>
    Promise.all([
      fetchPeers({ environmentId: props.environmentId, input: {} }),
      fetchCatalog({
        environmentId: props.environmentId,
        input: {
          ...(selectedEnvId === props.environmentId ? {} : { targetEnvironmentId: selectedEnvId }),
          includeInstalled: true,
          includeIcons: false,
        },
      }),
    ]),
  );

  const applyCatalogResults = useEffectEvent(
    ([peersResult, catalogResult]: Awaited<ReturnType<typeof fetchPeersAndCatalog>>) => {
      if (peersResult._tag === "Success") {
        setPeers(peersResult.value.peers);
      }
      if (catalogResult._tag === "Success") {
        setCatalog(catalogResult.value);
      } else {
        setError(
          errorDisplayMessage(squashAtomCommandFailure(catalogResult), messages) ??
            gt("Could not load apps and screens from this machine."),
        );
      }
      setLoading(false);
    },
  );

  const refreshSelectedMachine = (selectedEnvId: EnvironmentId) => {
    setLoading(true);
    setError(null);
    void fetchPeersAndCatalog(selectedEnvId).then(applyCatalogResults);
  };

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- fetches remote surface peers and catalog whenever the selected target machine changes
  useEffect(() => {
    let cancelled = false;
    void fetchPeersAndCatalog(targetEnvironmentId).then((results) => {
      if (!cancelled) applyCatalogResults(results);
    });
    return () => {
      cancelled = true;
    };
  }, [targetEnvironmentId]);

  const handleOpenTarget = async (key: string, target: RemoteSurfaceTarget) => {
    if (!props.canOperate || openingKey !== null) return;
    setOpeningKey(key);
    setError(null);
    const result = await openSurface({
      environmentId: props.environmentId,
      input: {
        ...(targetEnvironmentId === props.environmentId ? {} : { targetEnvironmentId }),
        target,
        ...(props.threadId ? { threadId: props.threadId } : {}),
        launchIfNeeded: true,
      },
    });
    setOpeningKey(null);
    if (result._tag === "Failure") {
      setError(
        errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
          gt("Could not open remote app or screen."),
      );
      return;
    }
    props.onSelectSession(result.value.sessionId);
  };

  const handleTailRemoteAction = async (action: RemoteSurfaceTailRemoteAction) => {
    if (!props.canOperate || tailRemoteBusy) return;
    setTailRemoteBusy(true);
    setError(null);
    const res = await tailRemoteCmd({
      environmentId: props.environmentId,
      input: {
        ...(targetEnvironmentId === props.environmentId ? {} : { targetEnvironmentId }),
        action,
      },
    });
    setTailRemoteBusy(false);
    if (res._tag === "Failure") {
      setError(
        errorDisplayMessage(squashAtomCommandFailure(res), messages) ??
          gt("TailRemote command failed."),
      );
      return;
    }
    refreshSelectedMachine(targetEnvironmentId);
  };

  const handleGrantPermission = async (permission: RemoteSurfacePermissionKind) => {
    await requestPermission({
      environmentId: props.environmentId,
      input: {
        ...(targetEnvironmentId === props.environmentId ? {} : { targetEnvironmentId }),
        permission,
      },
    });
    refreshSelectedMachine(targetEnvironmentId);
  };

  const normalizedQuery = query.trim().toLowerCase();
  const filteredApps = (catalog?.apps ?? []).filter(
    (app) =>
      normalizedQuery.length === 0 ||
      app.name.toLowerCase().includes(normalizedQuery) ||
      app.appId.toLowerCase().includes(normalizedQuery),
  );
  const runningApps = filteredApps.filter((app) => app.running);
  const installedApps = filteredApps.filter((app) => !app.running).slice(0, 40);

  const reachablePeers = peers.filter((peer) => peer.reachable && peer.supported && peer.enabled);
  const machines: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly subtitle?: string;
  }> = [
    { environmentId: props.environmentId, label: hostLabel },
    ...reachablePeers.map((peer) => ({
      environmentId: peer.environmentId,
      label: peer.label,
      ...(peer.hopPath.length > 1
        ? { subtitle: gt("{count} hops", { count: peer.hopPath.length }) }
        : {}),
    })),
  ];

  return (
    <View
      className="flex-1"
      style={{
        backgroundColor: themeVariables["--color-sheet-solid"],
        paddingTop: Math.max(insets.top, 12),
      }}
    >
      <View className="flex-row items-center justify-between gap-2 px-4 pb-3">
        <SheetCloseButton
          accessibilityLabel={gt("Close remote apps")}
          onClose={props.hasActiveSession ? props.onBackToSession : props.onClose}
        />
        <AppText className="flex-1 text-center font-t3-bold text-base text-foreground">
          <T>Remote Apps & Screen</T>
        </AppText>
        <ControlPill
          accessibilityLabel={gt("Refresh remote apps")}
          icon="arrow.clockwise"
          disabled={loading}
          onPress={() => refreshSelectedMachine(targetEnvironmentId)}
        />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-5 px-4 pt-1"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {machines.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row items-center gap-2"
          >
            {machines.map((machine) => {
              const selected = machine.environmentId === targetEnvironmentId;
              return (
                <Pressable
                  key={machine.environmentId}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    if (machine.environmentId !== targetEnvironmentId) {
                      setLoading(true);
                      setError(null);
                      setTargetEnvironmentId(machine.environmentId);
                    }
                  }}
                  className={
                    selected
                      ? "flex-row items-center gap-1.5 rounded-full border border-primary bg-subtle px-3.5 py-1.5"
                      : "flex-row items-center gap-1.5 rounded-full border border-subtle-strong px-3.5 py-1.5"
                  }
                >
                  <SymbolView
                    name="desktopcomputer"
                    size={14}
                    tintColor={themeVariables["--color-icon"]}
                  />
                  <AppText className="text-xs font-t3-medium text-foreground">
                    {machine.label}
                  </AppText>
                  {machine.subtitle ? (
                    <AppText className="text-xs text-foreground-muted">{machine.subtitle}</AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View className="flex-row items-center gap-2 rounded-xl border border-subtle-strong bg-subtle px-3 py-2">
          <SymbolView
            name="magnifyingglass"
            size={16}
            tintColor={themeVariables["--color-foreground-muted"]}
          />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={gt("Search apps on {machine}…", {
              machine:
                machines.find((entry) => entry.environmentId === targetEnvironmentId)?.label ??
                hostLabel,
            })}
            placeholderTextColor={themeVariables["--color-foreground-muted"]}
            autoCapitalize="none"
            autoCorrect={false}
            className="flex-1 text-sm text-foreground"
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Clear search")}
              onPress={() => setQuery("")}
            >
              <SymbolView
                name="xmark.circle.fill"
                size={16}
                tintColor={themeVariables["--color-foreground-muted"]}
              />
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <AppText selectable className="text-sm text-danger-foreground">
            {error}
          </AppText>
        ) : null}

        {catalog && (!catalog.supported || !catalog.policy.enabled) ? (
          <View className="gap-1.5 rounded-2xl border border-subtle-strong bg-subtle p-4">
            <AppText className="font-t3-medium text-sm text-foreground">
              {!catalog.policy.enabled ? (
                <T>Remote Apps & Screen is turned off on this machine</T>
              ) : (
                <T>Remote Apps & Screen is not supported on this machine</T>
              )}
            </AppText>
            {catalog.unavailableReason ? (
              <AppText className="text-xs text-foreground-muted">
                {catalog.unavailableReason}
              </AppText>
            ) : null}
          </View>
        ) : null}

        {catalog &&
        catalog.supported &&
        catalog.policy.enabled &&
        (catalog.permissions.screenRecording !== "granted" ||
          catalog.permissions.accessibility !== "granted") ? (
          <View className="gap-3 rounded-2xl border border-warning-border bg-warning p-4">
            <AppText className="font-t3-medium text-sm text-warning-foreground">
              {gt("macOS permissions needed on {machine}", { machine: catalog.label })}
            </AppText>
            <AppText className="text-xs text-warning-foreground">
              <T>
                Screen Recording streams live windows and displays; Accessibility forwards clicks
                and keyboard input.
              </T>
            </AppText>
            <View className="flex-row flex-wrap gap-2">
              {catalog.permissions.screenRecording !== "granted" ? (
                <Button
                  label={gt("Grant Screen Recording")}
                  tone="secondary"
                  onPress={() => void handleGrantPermission("screen-recording")}
                />
              ) : null}
              {catalog.permissions.accessibility !== "granted" ? (
                <Button
                  label={gt("Grant Accessibility")}
                  tone="secondary"
                  onPress={() => void handleGrantPermission("accessibility")}
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {catalog?.tailRemote?.installed ? (
          <View className="gap-3 rounded-2xl border border-subtle-strong bg-subtle p-4">
            <View className="flex-row items-center justify-between gap-2">
              <AppText className="font-t3-medium text-sm text-foreground">TailRemote</AppText>
              <AppText className="text-xs text-foreground-muted">
                {catalog.tailRemote.running ? gt("Running") : gt("Stopped")}
              </AppText>
            </View>
            {props.canOperate ? (
              <View className="flex-row flex-wrap gap-2">
                {catalog.tailRemote.running &&
                (catalog.tailRemote.url ?? catalog.tailRemote.directUrl) ? (
                  <Button
                    label={gt("Open Viewer")}
                    tone="secondary"
                    onPress={() => {
                      const targetUrl = catalog.tailRemote?.url ?? catalog.tailRemote?.directUrl;
                      if (targetUrl) void Linking.openURL(targetUrl);
                    }}
                  />
                ) : null}
                {catalog.tailRemote.displays.some((d) => d.isVirtual) ? (
                  <Button
                    label={gt("Remove Virtual Screen")}
                    tone="secondary"
                    disabled={tailRemoteBusy}
                    onPress={() => void handleTailRemoteAction({ kind: "removeVirtualDisplay" })}
                  />
                ) : (
                  <Button
                    label={gt("+ HiDPI Virtual Screen")}
                    tone="secondary"
                    disabled={tailRemoteBusy}
                    onPress={() =>
                      void handleTailRemoteAction({
                        kind: "addVirtualDisplay",
                        width: 1920,
                        height: 1080,
                        hiDpi: true,
                      })
                    }
                  />
                )}
                <Button
                  label={catalog.tailRemote.running ? gt("Stop Host") : gt("Start Host")}
                  tone="secondary"
                  disabled={tailRemoteBusy}
                  onPress={() =>
                    void handleTailRemoteAction(
                      catalog.tailRemote?.running
                        ? { kind: "stop" }
                        : { kind: "start", headless: true },
                    )
                  }
                />
              </View>
            ) : null}
            {catalog.tailRemote.peers.length > 0 ? (
              <View className="gap-2 pt-1">
                {catalog.tailRemote.peers.map((trPeer) => (
                  <View
                    key={trPeer.name}
                    className="flex-row items-center justify-between gap-2 rounded-xl border border-subtle-strong px-3 py-2"
                  >
                    <View className="min-w-0 flex-1">
                      <AppText numberOfLines={1} className="font-t3-medium text-xs text-foreground">
                        {trPeer.name}
                      </AppText>
                      <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                        {trPeer.online ? (trPeer.networkPath ?? gt("online")) : gt("offline")}
                      </AppText>
                    </View>
                    {trPeer.online && trPeer.url ? (
                      <Button
                        label={gt("Open")}
                        tone="secondary"
                        onPress={() => {
                          if (trPeer.url) void Linking.openURL(trPeer.url);
                        }}
                      />
                    ) : props.canOperate ? (
                      <Button
                        label={gt("Wake")}
                        tone="secondary"
                        disabled={tailRemoteBusy}
                        onPress={() =>
                          void handleTailRemoteAction({
                            kind: "wake",
                            target: trPeer.macAddress ?? trPeer.name,
                          })
                        }
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {props.sessions.length > 0 ? (
          <View className="gap-2">
            <AppText className="px-1 text-xs font-t3-bold uppercase text-foreground-muted">
              <T>Active sessions</T>
            </AppText>
            {props.sessions.map((session) => (
              <View
                key={session.sessionId}
                className="flex-row items-center gap-3 rounded-2xl border border-subtle-strong bg-subtle p-3"
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => props.onSelectSession(session.sessionId)}
                  className="min-w-0 flex-1"
                >
                  <AppText numberOfLines={1} className="font-t3-medium text-sm text-foreground">
                    {session.title}
                  </AppText>
                  <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                    {session.targetEnvironmentLabel}
                  </AppText>
                </Pressable>
                {props.canOperate ? (
                  <Button
                    label={gt("Stop")}
                    tone="secondary"
                    onPress={() => props.onStopSession(session)}
                  />
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {loading ? (
          <View className="items-center justify-center py-10">
            <AppActivityIndicator color={themeVariables["--color-icon"]} />
          </View>
        ) : catalog && catalog.supported && catalog.policy.enabled ? (
          <>
            {catalog.displays.length > 0 && normalizedQuery.length === 0 ? (
              <View className="gap-2">
                <AppText className="px-1 text-xs font-t3-bold uppercase text-foreground-muted">
                  <T>Screens</T>
                </AppText>
                {catalog.displays.map((display) => {
                  const itemKey = `display:${display.displayId}`;
                  return (
                    <Pressable
                      key={display.displayId}
                      accessibilityRole="button"
                      disabled={!props.canOperate || openingKey !== null}
                      onPress={() =>
                        void handleOpenTarget(itemKey, {
                          kind: "display",
                          displayId: display.displayId,
                          name: display.name,
                        })
                      }
                      className="flex-row items-center gap-3 rounded-2xl border border-subtle-strong p-3.5"
                    >
                      <SymbolView
                        name="desktopcomputer"
                        size={20}
                        tintColor={themeVariables["--color-icon"]}
                      />
                      <View className="min-w-0 flex-1">
                        <AppText
                          numberOfLines={1}
                          className="font-t3-medium text-sm text-foreground"
                        >
                          {display.name}
                        </AppText>
                        <AppText className="text-xs text-foreground-muted">
                          {`${display.width}×${display.height}`}
                        </AppText>
                      </View>
                      {openingKey === itemKey ? (
                        <AppActivityIndicator color={themeVariables["--color-icon"]} />
                      ) : (
                        <SymbolView
                          name="chevron.right"
                          size={16}
                          tintColor={themeVariables["--color-foreground-muted"]}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {runningApps.length > 0 ? (
              <View className="gap-2">
                <AppText className="px-1 text-xs font-t3-bold uppercase text-foreground-muted">
                  <T>Running apps</T>
                </AppText>
                {runningApps.map((app) => {
                  const itemKey = `app:${app.appId}`;
                  return (
                    <Pressable
                      key={app.appId}
                      accessibilityRole="button"
                      disabled={!props.canOperate || openingKey !== null}
                      onPress={() =>
                        void handleOpenTarget(itemKey, {
                          kind: "app",
                          appId: app.appId,
                          appName: app.name,
                        })
                      }
                      className="flex-row items-center gap-3 rounded-2xl border border-subtle-strong p-3.5"
                    >
                      <SymbolView
                        name="square.grid.2x2"
                        size={20}
                        tintColor={themeVariables["--color-icon"]}
                      />
                      <View className="min-w-0 flex-1">
                        <AppText
                          numberOfLines={1}
                          className="font-t3-medium text-sm text-foreground"
                        >
                          {app.name}
                        </AppText>
                        <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                          {app.windowCount > 0
                            ? gt("{count, plural, one {# window} other {# windows}}", {
                                count: app.windowCount,
                              })
                            : app.appId}
                        </AppText>
                      </View>
                      {openingKey === itemKey ? (
                        <AppActivityIndicator color={themeVariables["--color-icon"]} />
                      ) : (
                        <SymbolView
                          name="chevron.right"
                          size={16}
                          tintColor={themeVariables["--color-foreground-muted"]}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {installedApps.length > 0 ? (
              <View className="gap-2">
                <AppText className="px-1 text-xs font-t3-bold uppercase text-foreground-muted">
                  <T>Installed apps</T>
                </AppText>
                {installedApps.map((app) => {
                  const itemKey = `app:${app.appId}`;
                  return (
                    <Pressable
                      key={app.appId}
                      accessibilityRole="button"
                      disabled={!props.canOperate || openingKey !== null}
                      onPress={() =>
                        void handleOpenTarget(itemKey, {
                          kind: "app",
                          appId: app.appId,
                          appName: app.name,
                        })
                      }
                      className="flex-row items-center gap-3 rounded-2xl border border-subtle-strong p-3.5"
                    >
                      <SymbolView
                        name="play"
                        size={18}
                        tintColor={themeVariables["--color-foreground-muted"]}
                      />
                      <View className="min-w-0 flex-1">
                        <AppText
                          numberOfLines={1}
                          className="font-t3-medium text-sm text-foreground"
                        >
                          {app.name}
                        </AppText>
                        <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                          {app.appId}
                        </AppText>
                      </View>
                      {openingKey === itemKey ? (
                        <AppActivityIndicator color={themeVariables["--color-icon"]} />
                      ) : (
                        <SymbolView
                          name="chevron.right"
                          size={16}
                          tintColor={themeVariables["--color-foreground-muted"]}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
