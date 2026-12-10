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
  getIncomingShareSuggestedTarget?: () => string | null;
  clearIncomingShareSuggestedTarget?: () => void;
  donateShareSuggestion?: (
    conversationId: string,
    displayName: string,
    isGroup: boolean,
    environmentId: string | null,
    bindingId: string | null,
    agentId: string | null,
    avatarText: string | null,
  ) => Promise<boolean>;
  deleteShareSuggestion?: (conversationId: string) => Promise<boolean>;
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

export function readIncomingShareSuggestedTarget(): string | null {
  const mod = getNativeModule();
  if (!mod?.getIncomingShareSuggestedTarget) return null;
  try {
    return mod.getIncomingShareSuggestedTarget() ?? null;
  } catch {
    return null;
  }
}

export function clearIncomingShareSuggestedTarget(): void {
  const mod = getNativeModule();
  if (!mod?.clearIncomingShareSuggestedTarget) return;
  try {
    mod.clearIncomingShareSuggestedTarget();
  } catch {
    // Best-effort cleanup.
  }
}

export async function donateNativeShareSuggestion(input: {
  readonly conversationId: string;
  readonly displayName: string;
  readonly isGroup: boolean;
  readonly environmentId?: string | null;
  readonly bindingId?: string | null;
  readonly agentId?: string | null;
  readonly avatarText?: string | null;
}): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod?.donateShareSuggestion) return false;
  try {
    return await mod.donateShareSuggestion(
      input.conversationId,
      input.displayName,
      input.isGroup,
      input.environmentId ?? null,
      input.bindingId ?? null,
      input.agentId ?? null,
      input.avatarText ?? null,
    );
  } catch {
    return false;
  }
}

export async function deleteNativeShareSuggestion(conversationId: string): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod?.deleteShareSuggestion) return false;
  try {
    return await mod.deleteShareSuggestion(conversationId);
  } catch {
    return false;
  }
}
