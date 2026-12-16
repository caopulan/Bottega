import { useIsFocused } from "@react-navigation/native";
import type { EnvironmentId, RemoteSurfaceSessionId, ThreadId } from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { useEnvironmentQuery } from "../../state/query";
import { remoteSurfaceEnvironment } from "../../state/remoteSurfaces";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";

const PILL_ENTERING = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
const PILL_EXITING = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

export function ThreadRemoteSurfaceFloat(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly enabled: boolean;
  readonly top: number;
  readonly onOpen: (sessionId: RemoteSurfaceSessionId) => void;
}) {
  const gt = useGT();
  const focused = useIsFocused();
  const { themeVariables } = useAppearancePreferences();
  const state = useEnvironmentQuery(
    props.enabled
      ? remoteSurfaceEnvironment.state({ environmentId: props.environmentId, input: {} })
      : null,
  );
  const threadSessions = (state.data?.sessions ?? []).filter(
    (session) =>
      session.threadId === props.threadId &&
      session.status !== "ended" &&
      session.status !== "failed",
  );
  const [dismissedRevisions, setDismissedRevisions] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );

  const visibleSession = threadSessions.findLast(
    (session) => dismissedRevisions.get(session.sessionId) !== session.revealRevision,
  );

  if (!focused || !visibleSession) return null;

  return (
    <Animated.View
      entering={PILL_ENTERING}
      exiting={PILL_EXITING}
      pointerEvents="box-none"
      className="absolute left-3 z-30"
      style={{ top: props.top, maxWidth: 260 }}
    >
      <GlassSurface className="flex-row items-center gap-2 px-3 py-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Open remote surface, {title}", {
            title: visibleSession.title,
          })}
          onPress={() => props.onOpen(visibleSession.sessionId)}
          className="min-w-0 flex-1 flex-row items-center gap-2"
        >
          <SymbolView name="desktopcomputer" size={16} tintColor={themeVariables["--color-icon"]} />
          <View className="min-w-0 flex-1">
            <AppText numberOfLines={1} className="font-t3-medium text-xs text-foreground">
              {visibleSession.title}
            </AppText>
            <AppText numberOfLines={1} className="text-xs text-foreground-muted">
              {visibleSession.targetEnvironmentLabel}
            </AppText>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Dismiss remote surface banner")}
          hitSlop={8}
          onPress={() =>
            setDismissedRevisions((previous) => {
              const next = new Map(previous);
              next.set(visibleSession.sessionId, visibleSession.revealRevision);
              return next;
            })
          }
          className="size-5 items-center justify-center rounded-full"
        >
          <SymbolView
            name="xmark"
            size={11}
            tintColor={themeVariables["--color-foreground-muted"]}
          />
        </Pressable>
      </GlassSurface>
    </Animated.View>
  );
}
