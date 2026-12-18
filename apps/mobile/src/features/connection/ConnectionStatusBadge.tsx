import {
  unifiedConnectionStatus,
  type ConnectionIndicatorTone,
  type EnvironmentConnectionPresentation,
} from "@renaissancemind/client-runtime/connection";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { ConnectionStatusDot } from "./ConnectionStatusDot";

export function statusToneTextClassName(tone: ConnectionIndicatorTone): string {
  switch (tone) {
    case "live":
      return "text-adaptive-emerald-700-300";
    case "syncing":
      return "text-update-foreground";
    case "reconnecting":
      return "text-warning-foreground";
    case "offline":
      return "text-danger-foreground";
    case "muted":
      return "text-foreground-muted";
  }
}

export function statusToneSurfaceClassName(tone: ConnectionIndicatorTone): string {
  switch (tone) {
    case "live":
      return "bg-adaptive-emerald-500-a12-a16";
    case "syncing":
      return "bg-update";
    case "reconnecting":
      return "bg-warning";
    case "offline":
      return "bg-danger";
    case "muted":
      return "bg-subtle";
  }
}

/**
 * Compact subtitle line for conversation headers (Thread, Bot, Collaboration):
 * always shows a crisp status light dot; shows the context subtitle while live,
 * or the unified semantic status text while connecting, syncing, or offline.
 */
export function HeaderStatusSubtitle(props: {
  readonly connection: Pick<EnvironmentConnectionPresentation, "phase" | "awaitingApproval">;
  readonly contextSubtitle?: string | null;
  readonly syncing?: boolean;
  readonly syncError?: boolean;
  readonly statusOverride?: string | null;
  readonly align?: "left" | "center";
}) {
  const m = useMessages();
  const status = unifiedConnectionStatus({
    connection: props.connection,
    syncing: props.syncing === true,
    syncError: props.syncError === true,
    resolve: m,
  });
  const isLive = status.tone === "live";
  const text = isLive ? (props.contextSubtitle ?? null) : (props.statusOverride ?? status.label);
  const textClassName = isLive ? "text-foreground-muted" : statusToneTextClassName(status.tone);

  return (
    <View
      className={`flex-row items-center gap-1 ${props.align === "center" ? "justify-center" : ""}`}
    >
      <ConnectionStatusDot state={status.tone} pulse={status.isBusy} size={6} />
      {text ? (
        <AppText numberOfLines={1} className={`shrink text-xs ${textClassName}`}>
          {text}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * Unified inline status pill above Bot / Collaboration composers while an environment
 * is reconnecting, syncing with an error, offline, or disconnected.
 */
export function ConnectionStatusBanner(props: {
  readonly connection: Pick<EnvironmentConnectionPresentation, "phase" | "awaitingApproval">;
  readonly syncing?: boolean;
  readonly syncError?: boolean;
  readonly onRetry?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const status = unifiedConnectionStatus({
    connection: props.connection,
    syncing: props.syncing === true,
    syncError: props.syncError === true,
    resolve: m,
  });
  if (status.tone === "live") return null;

  const textClassName = statusToneTextClassName(status.tone);
  const surfaceClassName = statusToneSurfaceClassName(status.tone);

  return (
    <View
      accessibilityLiveRegion="polite"
      className={`flex-row items-center justify-between gap-2 rounded-xl px-3 py-1.5 ${surfaceClassName}`}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
        <ConnectionStatusDot state={status.tone} pulse={status.isBusy} size={7} />
        <AppText numberOfLines={1} className={`shrink text-xs font-t3-medium ${textClassName}`}>
          {status.label}
        </AppText>
      </View>
      {status.canRetry && props.onRetry ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={props.onRetry}
          className="px-1 py-0.5"
        >
          <AppText className={`text-xs font-t3-semibold ${textClassName}`}>
            {gt("Reconnect")}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
