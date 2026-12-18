import { scopedThreadKey, scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import type {
  DesktopAppWindowMode,
  DesktopWindowState,
  EnvironmentId,
  ScopedThreadRef,
  ThreadId,
} from "@renaissancemind/contracts";
import { create } from "zustand";

import type { DraftId } from "./composerDraftStore";
import type { AppRouter } from "./router";
import { buildThreadRouteParams, resolveThreadRouteTarget } from "./threadRoutes";

export function hasDesktopWindowsBridge(): boolean {
  return typeof window !== "undefined" && window.desktopBridge?.windows !== undefined;
}

const WINDOW_SESSION_STORAGE_KEY = "bottega:window-session:v1";
const WINDOW_PRESENCE_CHANNEL = "bottega:window-presence:v1";
const STALE_PEER_MAX_AGE_MS = 1000 * 60 * 60 * 12;

export interface PeerWindowPresence {
  readonly windowId: string;
  readonly isPrimary: boolean;
  readonly mode: DesktopAppWindowMode;
  readonly routePath: string;
  readonly threadKey: string | null;
  readonly updatedAt: number;
}

type WindowPresenceMessage =
  | { readonly type: "hello"; readonly windowId: string }
  | { readonly type: "presence"; readonly presence: PeerWindowPresence }
  | { readonly type: "goodbye"; readonly windowId: string }
  | { readonly type: "pulse"; readonly targetWindowId: string }
  | { readonly type: "dock-back"; readonly sourceWindowId: string; readonly routePath: string };

interface StoredWebWindowSession {
  readonly windowId: string;
  readonly isPrimary: boolean;
  readonly mode: DesktopAppWindowMode;
  readonly initialProjectScopeKeys: readonly string[];
  readonly initialCustomGroupId: string | null;
}

export interface WindowSessionStoreState {
  readonly windowId: string;
  readonly isPrimary: boolean;
  readonly mode: DesktopAppWindowMode;
  readonly alwaysOnTop: boolean;
  readonly focused: boolean;
  readonly initialProjectScopeKeys: readonly string[];
  readonly initialCustomGroupId: string | null;
  readonly currentRoutePath: string;
  readonly currentThreadKey: string | null;
  readonly pulseActive: boolean;
  readonly peersByWindowId: Readonly<Record<string, PeerWindowPresence>>;
}

function makeRandomWindowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `web-${hex}`;
  }
  return `web-${Math.random().toString(36).slice(2, 10)}`;
}

function parseUrlWindowBootstrap(): {
  readonly mode: DesktopAppWindowMode | null;
  readonly isSecondary: boolean;
  readonly projectScopeKeys: readonly string[];
  readonly customGroupId: string | null;
} {
  if (typeof window === "undefined") {
    return { mode: null, isSecondary: false, projectScopeKeys: [], customGroupId: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawMode = params.get("windowMode");
    const mode: DesktopAppWindowMode | null =
      rawMode === "focused" || rawMode === "surface" || rawMode === "workspace" ? rawMode : null;
    const rawScope = params.get("projectScope");
    const projectScopeKeys = rawScope
      ? rawScope
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : [];
    const customGroupId = params.get("customGroup")?.trim() || null;
    return {
      mode,
      isSecondary: mode !== null || params.get("secondaryWindow") === "1",
      projectScopeKeys,
      customGroupId,
    };
  } catch {
    return { mode: null, isSecondary: false, projectScopeKeys: [], customGroupId: null };
  }
}

function readStoredWebWindowSession(): StoredWebWindowSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(WINDOW_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredWebWindowSession>;
    if (typeof parsed.windowId !== "string" || parsed.windowId.length === 0) return null;
    const mode: DesktopAppWindowMode =
      parsed.mode === "focused" || parsed.mode === "surface" ? parsed.mode : "workspace";
    const initialProjectScopeKeys = Array.isArray(parsed.initialProjectScopeKeys)
      ? parsed.initialProjectScopeKeys.filter(
          (k): k is string => typeof k === "string" && k.length > 0,
        )
      : [];
    const initialCustomGroupId =
      typeof parsed.initialCustomGroupId === "string" && parsed.initialCustomGroupId.length > 0
        ? parsed.initialCustomGroupId
        : null;
    return {
      windowId: parsed.windowId,
      isPrimary: parsed.isPrimary !== false,
      mode,
      initialProjectScopeKeys,
      initialCustomGroupId,
    };
  } catch {
    return null;
  }
}

function writeStoredWebWindowSession(session: StoredWebWindowSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(WINDOW_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {}
}

function resolveInitialWindowSession(): WindowSessionStoreState {
  if (typeof window === "undefined") {
    return {
      windowId: "ssr-win",
      isPrimary: true,
      mode: "workspace",
      alwaysOnTop: false,
      focused: true,
      initialProjectScopeKeys: [],
      initialCustomGroupId: null,
      currentRoutePath: "/",
      currentThreadKey: null,
      pulseActive: false,
      peersByWindowId: {},
    };
  }

  const desktopState = hasDesktopWindowsBridge()
    ? (window.desktopBridge?.windows?.getCurrentState() ?? null)
    : null;
  if (desktopState !== null) {
    return {
      windowId: desktopState.windowId,
      isPrimary: desktopState.isPrimary,
      mode: desktopState.mode,
      alwaysOnTop: desktopState.alwaysOnTop,
      focused: desktopState.focused,
      initialProjectScopeKeys: desktopState.initialProjectScopeKeys,
      initialCustomGroupId: desktopState.initialCustomGroupId,
      currentRoutePath: "/",
      currentThreadKey: null,
      pulseActive: false,
      peersByWindowId: {},
    };
  }

  const existing = readStoredWebWindowSession();
  const urlBootstrap = parseUrlWindowBootstrap();
  const session: StoredWebWindowSession = existing ?? {
    windowId: makeRandomWindowId(),
    isPrimary: !urlBootstrap.isSecondary && window.opener == null,
    mode: urlBootstrap.mode ?? "workspace",
    initialProjectScopeKeys: urlBootstrap.projectScopeKeys,
    initialCustomGroupId: urlBootstrap.customGroupId,
  };
  writeStoredWebWindowSession(session);

  return {
    windowId: session.windowId,
    isPrimary: session.isPrimary,
    mode: session.mode,
    alwaysOnTop: false,
    focused: typeof document !== "undefined" ? document.hasFocus() : true,
    initialProjectScopeKeys: session.initialProjectScopeKeys,
    initialCustomGroupId: session.initialCustomGroupId,
    currentRoutePath: "/",
    currentThreadKey: null,
    pulseActive: false,
    peersByWindowId: {},
  };
}

export const useWindowSessionStore = create<WindowSessionStoreState>(() =>
  resolveInitialWindowSession(),
);

export function buildThreadWindowRoutePath(threadRef: ScopedThreadRef): string {
  const params = buildThreadRouteParams(threadRef);
  return `/${encodeURIComponent(params.environmentId)}/${encodeURIComponent(params.threadId)}`;
}

function buildSurfaceWindowRoutePath(environmentId: EnvironmentId, sessionId: string): string {
  return `/surface/${encodeURIComponent(environmentId)}/${encodeURIComponent(sessionId)}`;
}

export function selectPeerWindowForThread(
  peersByWindowId: Readonly<Record<string, PeerWindowPresence>>,
  threadKey: string | null,
): PeerWindowPresence | null {
  if (!threadKey) return null;
  const now = Date.now();
  let workspaceMatch: PeerWindowPresence | null = null;
  for (const peer of Object.values(peersByWindowId)) {
    if (peer.threadKey !== threadKey) continue;
    if (now - peer.updatedAt > STALE_PEER_MAX_AGE_MS) continue;
    if (peer.mode === "focused") {
      return peer;
    }
    workspaceMatch ??= peer;
  }
  return workspaceMatch;
}

export function usePeerWindowForThread(threadKey: string | null): PeerWindowPresence | null {
  return useWindowSessionStore((state) =>
    selectPeerWindowForThread(state.peersByWindowId, threadKey),
  );
}

let broadcastChannel: BroadcastChannel | null = null;
const openedWebChildWindows = new Map<string, Window>();
let pulseClearTimer: ReturnType<typeof setTimeout> | null = null;

function getPresenceChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (broadcastChannel !== null) return broadcastChannel;
  try {
    broadcastChannel = new BroadcastChannel(WINDOW_PRESENCE_CHANNEL);
    return broadcastChannel;
  } catch {
    return null;
  }
}

function postPresenceMessage(message: WindowPresenceMessage): void {
  const channel = getPresenceChannel();
  if (!channel) return;
  try {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is scoped to the origin
    channel.postMessage(message);
  } catch {}
}

function currentSelfPresence(): PeerWindowPresence {
  const state = useWindowSessionStore.getState();
  return {
    windowId: state.windowId,
    isPrimary: state.isPrimary,
    mode: state.mode,
    routePath: state.currentRoutePath,
    threadKey: state.currentThreadKey,
    updatedAt: Date.now(),
  };
}

function triggerAttentionPulse(): void {
  if (pulseClearTimer !== null) {
    clearTimeout(pulseClearTimer);
  }
  useWindowSessionStore.setState({ pulseActive: true });
  pulseClearTimer = setTimeout(() => {
    pulseClearTimer = null;
    useWindowSessionStore.setState({ pulseActive: false });
  }, 360);
}

function buildWebWindowUrl(input: {
  readonly mode: DesktopAppWindowMode;
  readonly routePath: string;
  readonly projectScopeKeys?: readonly string[] | undefined;
  readonly customGroupId?: string | null | undefined;
}): string {
  const normalizedPath = input.routePath.startsWith("/") ? input.routePath : `/${input.routePath}`;
  const url = new URL(normalizedPath, window.location.origin);
  url.searchParams.set("windowMode", input.mode);
  url.searchParams.set("secondaryWindow", "1");
  if (input.projectScopeKeys && input.projectScopeKeys.length > 0) {
    url.searchParams.set("projectScope", input.projectScopeKeys.join(","));
  }
  if (input.customGroupId) {
    url.searchParams.set("customGroup", input.customGroupId);
  }
  return url.toString();
}

export async function focusPeerWindow(windowId: string): Promise<boolean> {
  postPresenceMessage({ type: "pulse", targetWindowId: windowId });
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    return desktopWindows.focusWindow(windowId);
  }
  const child = openedWebChildWindows.get(windowId);
  if (child && !child.closed) {
    child.focus();
    return true;
  }
  return false;
}

export async function openWorkspaceWindow(options?: {
  readonly routePath?: string;
  readonly projectScopeKeys?: readonly string[];
  readonly customGroupId?: string | null;
  readonly screenPoint?: { readonly x: number; readonly y: number };
}): Promise<void> {
  const routePath = options?.routePath ?? "/";
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    await desktopWindows.open({
      mode: "workspace",
      routePath,
      ...(options?.projectScopeKeys ? { projectScopeKeys: [...options.projectScopeKeys] } : {}),
      ...(options?.customGroupId !== undefined ? { customGroupId: options.customGroupId } : {}),
      ...(options?.screenPoint ? { screenPoint: options.screenPoint } : {}),
    });
    return;
  }
  const url = buildWebWindowUrl({
    mode: "workspace",
    routePath,
    projectScopeKeys: options?.projectScopeKeys,
    customGroupId: options?.customGroupId,
  });
  window.open(url, "_blank");
}

export async function openFocusedThreadWindow(
  threadRef: ScopedThreadRef,
  options?: {
    readonly screenPoint?: { readonly x: number; readonly y: number };
    readonly alwaysOnTop?: boolean;
    readonly forceNew?: boolean;
  },
): Promise<void> {
  const key = scopedThreadKey(threadRef);
  const routePath = buildThreadWindowRoutePath(threadRef);
  if (!options?.forceNew) {
    const existing = selectPeerWindowForThread(
      useWindowSessionStore.getState().peersByWindowId,
      key,
    );
    if (existing?.mode === "focused") {
      const focused = await focusPeerWindow(existing.windowId);
      if (focused) return;
    }
  }

  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    const result = await desktopWindows.open({
      mode: "focused",
      routePath,
      ...(options?.screenPoint ? { screenPoint: options.screenPoint } : {}),
      ...(options?.alwaysOnTop !== undefined ? { alwaysOnTop: options.alwaysOnTop } : {}),
      ...(options?.forceNew !== undefined ? { forceNew: options.forceNew } : {}),
    });
    if (result.reused) {
      postPresenceMessage({ type: "pulse", targetWindowId: result.windowId });
    }
    return;
  }

  const url = buildWebWindowUrl({ mode: "focused", routePath });
  const left = options?.screenPoint ? Math.max(0, Math.round(options.screenPoint.x - 280)) : 120;
  const top = options?.screenPoint ? Math.max(0, Math.round(options.screenPoint.y - 24)) : 90;
  const features = `popup=yes,width=560,height=720,left=${left},top=${top}`;
  const child = window.open(url, options?.forceNew ? "_blank" : `bottega-focused:${key}`, features);
  if (child) {
    openedWebChildWindows.set(key, child);
    child.focus();
  }
}

export async function openSurfaceWindow(input: {
  readonly environmentId: EnvironmentId;
  readonly sessionId: string;
  readonly preferredSize?: { readonly width: number; readonly height: number };
  readonly alwaysOnTop?: boolean;
  readonly forceNew?: boolean;
}): Promise<void> {
  const routePath = buildSurfaceWindowRoutePath(input.environmentId, input.sessionId);
  const key = `surface:${input.environmentId}:${input.sessionId}`;
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    const result = await desktopWindows.open({
      mode: "surface",
      routePath,
      ...(input.preferredSize ? { preferredSize: input.preferredSize } : {}),
      ...(input.alwaysOnTop !== undefined ? { alwaysOnTop: input.alwaysOnTop } : {}),
      ...(input.forceNew !== undefined ? { forceNew: input.forceNew } : {}),
    });
    if (result.reused) {
      postPresenceMessage({ type: "pulse", targetWindowId: result.windowId });
    }
    return;
  }

  const url = buildWebWindowUrl({ mode: "surface", routePath });
  const width = input.preferredSize ? Math.max(420, Math.round(input.preferredSize.width)) : 1080;
  const height = input.preferredSize ? Math.max(340, Math.round(input.preferredSize.height)) : 760;
  const features = `popup=yes,width=${width},height=${height},left=140,top=90`;
  const child = window.open(url, input.forceNew ? "_blank" : `bottega-${key}`, features);
  if (child) {
    openedWebChildWindows.set(key, child);
    child.focus();
  } else {
    window.location.assign(routePath);
  }
}

export async function toggleCurrentWindowAlwaysOnTop(): Promise<void> {
  const desktopWindows = window.desktopBridge?.windows;
  if (!desktopWindows) return;
  const next = !useWindowSessionStore.getState().alwaysOnTop;
  const updated = await desktopWindows.setAlwaysOnTop(next);
  if (updated) {
    applyDesktopWindowState(updated);
  }
}

export async function promoteCurrentWindowToWorkspace(): Promise<void> {
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    const updated = await desktopWindows.setMode("workspace");
    if (updated) {
      applyDesktopWindowState(updated);
    }
  } else {
    const current = useWindowSessionStore.getState();
    useWindowSessionStore.setState({ mode: "workspace" });
    writeStoredWebWindowSession({
      windowId: current.windowId,
      isPrimary: current.isPrimary,
      mode: "workspace",
      initialProjectScopeKeys: current.initialProjectScopeKeys,
      initialCustomGroupId: current.initialCustomGroupId,
    });
  }
  postPresenceMessage({ type: "presence", presence: currentSelfPresence() });
}

export async function dockBackCurrentWindow(routePath?: string): Promise<void> {
  const state = useWindowSessionStore.getState();
  const targetRoutePath = routePath ?? state.currentRoutePath;
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    postPresenceMessage({ type: "goodbye", windowId: state.windowId });
    await desktopWindows.dockBack(targetRoutePath);
    return;
  }

  postPresenceMessage({
    type: "dock-back",
    sourceWindowId: state.windowId,
    routePath: targetRoutePath,
  });
  postPresenceMessage({ type: "goodbye", windowId: state.windowId });
  window.close();
  // Browsers block window.close() on tabs not opened by script; promote in place as fallback.
  setTimeout(() => {
    if (!window.closed) {
      void promoteCurrentWindowToWorkspace();
    }
  }, 120);
}

export async function closeCurrentAppWindow(): Promise<void> {
  const state = useWindowSessionStore.getState();
  postPresenceMessage({ type: "goodbye", windowId: state.windowId });
  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    await desktopWindows.closeCurrent();
    return;
  }
  window.close();
}

function applyDesktopWindowState(next: DesktopWindowState): void {
  useWindowSessionStore.setState({
    windowId: next.windowId,
    isPrimary: next.isPrimary,
    mode: next.mode,
    alwaysOnTop: next.alwaysOnTop,
    focused: next.focused,
  });
}

interface WindowSessionDraftLookup {
  getState(): {
    getDraftSession(
      draftId: DraftId,
    ): { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } | null;
  };
  subscribe(listener: () => void): () => void;
}

function readRouterActiveThreadKey(
  router: AppRouter,
  draftStore?: WindowSessionDraftLookup,
): string | null {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  if (!target) return null;
  if (target.kind === "server") {
    return scopedThreadKey(target.threadRef);
  }
  const draft = draftStore?.getState().getDraftSession(target.draftId) ?? null;
  return draft ? scopedThreadKey(scopeThreadRef(draft.environmentId, draft.threadId)) : null;
}

export function startWindowSessionRuntime(
  router: AppRouter,
  draftStore?: WindowSessionDraftLookup,
): () => void {
  const disposers: Array<() => void> = [];

  const syncRoutePresence = () => {
    const routePath = router.state.location.pathname || "/";
    const threadKey = readRouterActiveThreadKey(router, draftStore);
    const current = useWindowSessionStore.getState();
    if (current.currentRoutePath === routePath && current.currentThreadKey === threadKey) {
      return;
    }
    useWindowSessionStore.setState({
      currentRoutePath: routePath,
      currentThreadKey: threadKey,
    });
    void window.desktopBridge?.windows?.reportRoute(routePath).catch(() => undefined);
    postPresenceMessage({ type: "presence", presence: currentSelfPresence() });
  };

  disposers.push(router.subscribe("onResolved", syncRoutePresence));
  if (draftStore) {
    disposers.push(draftStore.subscribe(syncRoutePresence));
  }

  const desktopWindows = window.desktopBridge?.windows;
  if (desktopWindows) {
    disposers.push(
      desktopWindows.onStateChange((nextState) => {
        const previousMode = useWindowSessionStore.getState().mode;
        applyDesktopWindowState(nextState);
        if (previousMode !== nextState.mode) {
          postPresenceMessage({ type: "presence", presence: currentSelfPresence() });
        }
      }),
    );
    disposers.push(
      desktopWindows.onNavigateRequest((routePath) => {
        void router.navigate({ href: routePath });
      }),
    );
  }

  const onWindowFocus = () => useWindowSessionStore.setState({ focused: true });
  const onWindowBlur = () => useWindowSessionStore.setState({ focused: false });
  window.addEventListener("focus", onWindowFocus);
  window.addEventListener("blur", onWindowBlur);
  disposers.push(() => {
    window.removeEventListener("focus", onWindowFocus);
    window.removeEventListener("blur", onWindowBlur);
  });

  const channel = getPresenceChannel();
  if (channel) {
    const onMessage = (event: MessageEvent<WindowPresenceMessage>) => {
      const data = event.data;
      if (!data || typeof data !== "object" || !("type" in data)) return;
      const self = useWindowSessionStore.getState();
      switch (data.type) {
        case "hello": {
          if (data.windowId === self.windowId) return;
          postPresenceMessage({ type: "presence", presence: currentSelfPresence() });
          return;
        }
        case "presence": {
          if (data.presence.windowId === self.windowId) return;
          useWindowSessionStore.setState((state) => ({
            peersByWindowId: {
              ...state.peersByWindowId,
              [data.presence.windowId]: data.presence,
            },
          }));
          return;
        }
        case "goodbye": {
          if (data.windowId === self.windowId) return;
          useWindowSessionStore.setState((state) => {
            if (!(data.windowId in state.peersByWindowId)) return state;
            const next = { ...state.peersByWindowId };
            delete next[data.windowId];
            return { peersByWindowId: next };
          });
          return;
        }
        case "pulse": {
          if (data.targetWindowId === self.windowId) {
            triggerAttentionPulse();
          }
          return;
        }
        case "dock-back": {
          if (!hasDesktopWindowsBridge() && self.isPrimary && self.mode === "workspace") {
            void router.navigate({ href: data.routePath });
            window.focus();
            triggerAttentionPulse();
          }
          return;
        }
      }
    };
    channel.addEventListener("message", onMessage);
    disposers.push(() => channel.removeEventListener("message", onMessage));
  }

  const announceGoodbye = () => {
    postPresenceMessage({ type: "goodbye", windowId: useWindowSessionStore.getState().windowId });
  };
  window.addEventListener("pagehide", announceGoodbye);
  window.addEventListener("beforeunload", announceGoodbye);
  disposers.push(() => {
    window.removeEventListener("pagehide", announceGoodbye);
    window.removeEventListener("beforeunload", announceGoodbye);
  });

  syncRoutePresence();
  postPresenceMessage({ type: "hello", windowId: useWindowSessionStore.getState().windowId });
  postPresenceMessage({ type: "presence", presence: currentSelfPresence() });

  return () => {
    for (const dispose of disposers) dispose();
  };
}
