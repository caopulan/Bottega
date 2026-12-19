import { ClientSettingsSchema, type ClientSettings } from "@renaissancemind/contracts";

import { getLocalStorageItem, setLocalStorageItem } from "./hooks/useLocalStorage";

const CLIENT_SETTINGS_STORAGE_KEY = "bottega:client-settings:v1";

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function readBrowserClientSettings(): ClientSettings | null {
  if (!hasWindow()) {
    return null;
  }

  return getLocalStorageItem(CLIENT_SETTINGS_STORAGE_KEY, ClientSettingsSchema);
}

export function writeBrowserClientSettings(settings: ClientSettings): void {
  if (!hasWindow()) {
    return;
  }

  setLocalStorageItem(CLIENT_SETTINGS_STORAGE_KEY, settings, ClientSettingsSchema);
}

// Electron persists through IPC. Only announce the write, so other windows reload from the host.
const desktopWrites = () =>
  hasWindow() && window.desktopBridge && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel(CLIENT_SETTINGS_STORAGE_KEY)
    : null;

export function announceDesktopClientSettingsWrite(): void {
  const channel = desktopWrites();
  if (!channel) return;
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is scoped to the origin
  channel.postMessage(null);
  channel.close();
}

/** Storage events fire only for other tabs' writes; a null key means storage was cleared. */
export function subscribeBrowserClientSettingsWrites(onChange: () => void): () => void {
  if (!hasWindow()) {
    return () => undefined;
  }
  const channel = desktopWrites();
  if (channel) {
    channel.onmessage = onChange;
    return () => channel.close();
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CLIENT_SETTINGS_STORAGE_KEY || event.key === null) {
      onChange();
    }
  };
  const target = window;
  target.addEventListener("storage", handleStorage);
  return () => target.removeEventListener("storage", handleStorage);
}
