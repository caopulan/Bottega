import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_SIDEBAR_STATUS_RING_MODE,
  type SidebarStatusRingMode,
} from "@renaissancemind/contracts/settings";
import {
  isDefaultSidebarStatusGroupVisibility,
  resolveSidebarStatusGroupVisibility,
  type SidebarStatusGroupVisibility,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { AsyncResult } from "effect/reactivity";
import { Platform } from "react-native";

import type { Preferences } from "../../../persistence/mobile-preferences";
import { mobilePreferencesAtom } from "../../../state/preferences";

export interface ResolvedMobileStatusRingPreferences {
  readonly mode: SidebarStatusRingMode;
  readonly groupOverrides: Readonly<Record<string, boolean>>;
  readonly groupVisibility: SidebarStatusGroupVisibility;
  readonly flow: boolean;
  readonly showEmpty: boolean;
  readonly ready: boolean;
}

export function defaultMobileStatusRingShowEmpty(platformOS: string = Platform.OS): boolean {
  return platformOS === "ios";
}

export function resolveMobileStatusRingPreferences(
  saved: Preferences | undefined,
  platformOS: string = Platform.OS,
): Omit<ResolvedMobileStatusRingPreferences, "ready"> {
  const mode = saved?.statusRingMode ?? DEFAULT_SIDEBAR_STATUS_RING_MODE;
  const groupOverrides = saved?.statusRingGroups ?? {};
  const groupVisibility = resolveSidebarStatusGroupVisibility(groupOverrides);
  const flow = saved?.statusRingFlow ?? true;
  const showEmpty = saved?.statusRingShowEmpty ?? defaultMobileStatusRingShowEmpty(platformOS);
  return { mode, groupOverrides, groupVisibility, flow, showEmpty };
}

export function isDefaultMobileStatusRingPreferences(
  resolved: Omit<ResolvedMobileStatusRingPreferences, "ready">,
  platformOS: string = Platform.OS,
): boolean {
  return (
    resolved.mode === DEFAULT_SIDEBAR_STATUS_RING_MODE &&
    isDefaultSidebarStatusGroupVisibility(resolved.groupVisibility) &&
    resolved.flow &&
    resolved.showEmpty === defaultMobileStatusRingShowEmpty(platformOS)
  );
}

export function useStatusRingPreferences(): ResolvedMobileStatusRingPreferences {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const ready = AsyncResult.isSuccess(preferences) && !preferences.waiting;
  const saved = AsyncResult.isSuccess(preferences) ? preferences.value : undefined;
  return {
    ...resolveMobileStatusRingPreferences(saved),
    ready,
  };
}
