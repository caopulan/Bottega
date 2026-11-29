import { requireOptionalNativeModule } from "expo";

export interface WidgetPushTokenState {
  readonly available: boolean;
  readonly token: string | null;
  readonly widgetKinds: readonly string[];
  readonly updatedAt: number | null;
}

interface T3PrivatePushNativeModule {
  getWidgetPushTokenState(): WidgetPushTokenState;
  syncWidgetCredentials(configJson: string, tokensByEnvJson: string): boolean;
  clearWidgetCredentials(): boolean;
  reloadWorkspaceWidgets(): void;
}

function getNativeModule(): T3PrivatePushNativeModule | null {
  return requireOptionalNativeModule<T3PrivatePushNativeModule>("T3PrivatePush") ?? null;
}

export function readWidgetPushTokenState(): WidgetPushTokenState {
  const mod = getNativeModule();
  if (!mod) {
    return { available: false, token: null, widgetKinds: [], updatedAt: null };
  }
  try {
    return mod.getWidgetPushTokenState();
  } catch {
    return { available: false, token: null, widgetKinds: [], updatedAt: null };
  }
}

export function syncNativeWidgetCredentials(configJson: string, tokensByEnvJson: string): boolean {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return mod.syncWidgetCredentials(configJson, tokensByEnvJson);
  } catch {
    return false;
  }
}

export function clearNativeWidgetCredentials(): boolean {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return mod.clearWidgetCredentials();
  } catch {
    return false;
  }
}

export function reloadNativeWorkspaceWidgets(): void {
  const mod = getNativeModule();
  if (!mod) return;
  try {
    mod.reloadWorkspaceWidgets();
  } catch {
    // Best-effort refresh.
  }
}
