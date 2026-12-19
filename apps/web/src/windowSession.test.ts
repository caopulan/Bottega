import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { isWindowTearOffPoint } from "./components/chat/threadContextDrag";
import { PERSISTED_STATE_KEY, persistState, parsePersistedState } from "./uiStateStore";
import {
  buildThreadWindowRoutePath,
  dockBackCurrentWindow,
  openFocusedThreadWindow,
  selectPeerWindowForThread,
  useWindowSessionStore,
  type PeerWindowPresence,
} from "./windowSession";

function createStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => {
      store.clear();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe("windowSession", () => {
  let localStorageStub: Storage;
  let sessionStorageStub: Storage;
  let windowStub: Record<string, unknown>;

  const FIXED_NOW = Date.UTC(2026, 11, 16, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    localStorageStub = createStorageStub();
    sessionStorageStub = createStorageStub();
    windowStub = {
      localStorage: localStorageStub,
      sessionStorage: sessionStorageStub,
      innerWidth: 1200,
      innerHeight: 800,
      location: {
        pathname: "/",
        search: "",
        hash: "",
        href: "http://localhost/",
      },
    };
    vi.stubGlobal("window", windowStub);
    vi.stubGlobal("localStorage", localStorageStub);
    vi.stubGlobal("sessionStorage", sessionStorageStub);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("prefers a focused pop-out peer window over a workspace peer window for the same thread", () => {
    const peers: Record<string, PeerWindowPresence> = {
      "win-2": {
        windowId: "win-2",
        isPrimary: false,
        mode: "workspace",
        routePath: "/env-1/thread-1",
        threadKey: "env-1:thread-1",
        updatedAt: FIXED_NOW,
      },
      "win-3": {
        windowId: "win-3",
        isPrimary: false,
        mode: "focused",
        routePath: "/env-1/thread-1",
        threadKey: "env-1:thread-1",
        updatedAt: FIXED_NOW,
      },
    };

    expect(selectPeerWindowForThread(peers, "env-1:thread-1")?.windowId).toBe("win-3");
    expect(selectPeerWindowForThread(peers, "env-1:other")).toBeNull();
  });

  it("focuses an existing focused pop-out window instead of opening a duplicate unless forceNew is set", async () => {
    const open = vi.fn(async () => ({ windowId: "win-4", reused: false }));
    const focusWindow = vi.fn(async () => true);
    const initialSessionState = useWindowSessionStore.getState();

    windowStub.desktopBridge = {
      windows: {
        getCurrentState: () => null,
        open,
        focusWindow,
        setAlwaysOnTop: vi.fn(async () => null),
        setMode: vi.fn(async () => null),
        dockBack: vi.fn(async () => true),
        closeCurrent: vi.fn(async () => undefined),
        reportRoute: vi.fn(async () => undefined),
        onStateChange: () => () => {},
        onNavigateRequest: () => () => {},
      },
    };

    const ref = scopeThreadRef(EnvironmentId.make("env-1"), ThreadId.make("thread-9"));
    useWindowSessionStore.setState({
      peersByWindowId: {
        "win-existing": {
          windowId: "win-existing",
          isPrimary: false,
          mode: "focused",
          routePath: buildThreadWindowRoutePath(ref),
          threadKey: "env-1:thread-9",
          updatedAt: FIXED_NOW,
        },
      },
    });

    await openFocusedThreadWindow(ref);
    expect(focusWindow).toHaveBeenCalledWith("win-existing");
    expect(open).not.toHaveBeenCalled();

    await openFocusedThreadWindow(ref, { forceNew: true });
    expect(open).toHaveBeenCalledWith({
      mode: "focused",
      routePath: "/env-1/thread-9",
      forceNew: true,
    });

    useWindowSessionStore.setState(initialSessionState);
  });

  it("docks a focused thread window back to the main workspace route", async () => {
    const dockBack = vi.fn(async () => true);
    windowStub.desktopBridge = {
      windows: {
        getCurrentState: () => null,
        open: vi.fn(async () => ({ windowId: "win-2", reused: false })),
        focusWindow: vi.fn(async () => true),
        setAlwaysOnTop: vi.fn(async () => null),
        setMode: vi.fn(async () => null),
        dockBack,
        closeCurrent: vi.fn(async () => undefined),
        reportRoute: vi.fn(async () => undefined),
        onStateChange: () => () => {},
        onNavigateRequest: () => () => {},
      },
    };

    await dockBackCurrentWindow("/env-1/thread-42");
    expect(dockBack).toHaveBeenCalledWith("/env-1/thread-42");
  });

  it("keeps secondary window project scopes isolated from the primary window's localStorage scope", () => {
    const initialSessionState = useWindowSessionStore.getState();
    localStorageStub.setItem(
      PERSISTED_STATE_KEY,
      JSON.stringify({
        sidebarProjectScopeKeys: ["project-frontend"],
        sidebarCustomGroupId: "group-fe",
      }),
    );

    useWindowSessionStore.setState({ isPrimary: false });
    persistState({
      projectExpandedById: { "project-backend": true },
      projectOrder: ["project-frontend", "project-backend"],
      sidebarProjectScopeKeys: ["project-backend"],
      sidebarExcludedEnvironmentIds: [],
      sidebarCustomGroupId: null,
      threadLastVisitedAtById: {},
      defaultAdvertisedEndpointKey: null,
      pullRequestMergeMethod: "merge",
    });

    const persistedRaw = localStorageStub.getItem(PERSISTED_STATE_KEY);
    const persisted = parsePersistedState(JSON.parse(persistedRaw ?? "{}"));
    expect(persisted.sidebarProjectScopeKeys).toEqual(["project-frontend"]);
    expect(persisted.sidebarCustomGroupId).toBe("group-fe");
    expect(persisted.projectExpandedById).toEqual({ "project-backend": true });

    useWindowSessionStore.setState(initialSessionState);
  });

  it("detects tear-off points outside the window viewport threshold without claiming in-window drops", () => {
    windowStub.innerWidth = 1000;
    windowStub.innerHeight = 700;

    expect(isWindowTearOffPoint({ x: 500, y: 350 })).toBe(false);
    expect(isWindowTearOffPoint({ x: -10, y: 350 })).toBe(false);
    expect(isWindowTearOffPoint({ x: -45, y: 350 })).toBe(true);
    expect(isWindowTearOffPoint({ x: 1050, y: 350 })).toBe(true);
    expect(isWindowTearOffPoint({ x: 500, y: 745 })).toBe(true);
  });
});
