import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Electron from "electron";
import { vi } from "vite-plus/test";

vi.mock("electron", async (importOriginal) => ({
  ...(await importOriginal<typeof import("electron")>()),
  session: {
    fromPartition: vi.fn(() => ({
      getUserAgent: vi.fn(() => "Mozilla/5.0 Electron/41.5.0 bottega/1.2.3"),
      setPermissionRequestHandler: vi.fn(),
      setUserAgent: vi.fn(),
    })),
  },
  screen: {
    getAllDisplays: vi.fn(() => [
      {
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      },
    ]),
  },
}));

import * as DesktopAssets from "../app/DesktopAssets.ts";
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopPrimaryPaste from "../app/DesktopPrimaryPaste.ts";
import * as DesktopState from "../app/DesktopState.ts";
import * as DesktopServerExposure from "../backend/DesktopServerExposure.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronMenu from "../electron/ElectronMenu.ts";
import * as ElectronPowerMonitor from "../electron/ElectronPowerMonitor.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import * as ElectronTheme from "../electron/ElectronTheme.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import { DESKTOP_WINDOW_NAVIGATE_REQUEST_CHANNEL } from "../ipc/channels.ts";
import * as PreviewManager from "../preview/Manager.ts";
import * as PreviewPasskeys from "../preview/Passkeys.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as DesktopRendererHistory from "../telemetry/DesktopRendererHistory.ts";
import * as DesktopWindow from "./DesktopWindow.ts";

const environmentInput = {
  dirname: "/repo/apps/desktop/dist-electron",
  homeDirectory: "/Users/alice",
  platform: "darwin",
  processArch: "arm64",
  appVersion: "1.2.3",
  appPath: "/repo",
  isPackaged: false,
  resourcesPath: "/repo/resources",
  runningUnderArm64Translation: false,
} satisfies DesktopEnvironment.MakeDesktopEnvironmentInput;

function makeFakeBrowserWindow(
  id: number,
  initialBounds = { x: 100, y: 80, width: 1100, height: 780 },
) {
  const windowListeners = new Map<string, (...args: readonly unknown[]) => void>();
  const webContentsListeners = new Map<string, (...args: readonly unknown[]) => void>();
  let bounds = { ...initialBounds };
  let alwaysOnTop = false;
  let destroyed = false;

  const webContents = {
    id: 100 + id,
    mainFrame: { id: 1000 + id },
    session: {
      setPermissionRequestHandler: vi.fn(),
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
      },
    },
    copyImageAt: vi.fn(),
    focus: vi.fn(),
    isDestroyed: vi.fn(() => destroyed),
    getURL: vi.fn(() => "http://127.0.0.1:5733/"),
    getZoomLevel: vi.fn(() => 0),
    getZoomFactor: vi.fn(() => 1),
    setZoomLevel: vi.fn(),
    isLoadingMainFrame: vi.fn(() => false),
    navigationHistory: {
      canGoBack: vi.fn(() => false),
      canGoForward: vi.fn(() => false),
      goBack: vi.fn(),
      goForward: vi.fn(),
    },
    on: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      webContentsListeners.set(eventName, listener);
    }),
    once: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      webContentsListeners.set(eventName, listener);
    }),
    openDevTools: vi.fn(),
    reload: vi.fn(),
    reloadIgnoringCache: vi.fn(),
    replaceMisspelling: vi.fn(),
    send: vi.fn(),
    setBackgroundThrottling: vi.fn(),
    setIgnoreMenuShortcuts: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    toggleDevTools: vi.fn(),
  };

  const window = {
    id,
    close: vi.fn(() => {
      destroyed = true;
      windowListeners.get("closed")?.();
    }),
    focus: vi.fn(),
    getBounds: vi.fn(() => ({ ...bounds })),
    getNormalBounds: vi.fn(() => ({ ...bounds })),
    setBounds: vi.fn((next: Electron.Rectangle) => {
      bounds = { ...next };
    }),
    isAlwaysOnTop: vi.fn(() => alwaysOnTop),
    setAlwaysOnTop: vi.fn((next: boolean) => {
      alwaysOnTop = next;
    }),
    isDestroyed: vi.fn(() => destroyed),
    isFullScreen: vi.fn(() => false),
    isMaximized: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isVisible: vi.fn(() => true),
    loadURL: vi.fn<(url: string) => Promise<void>>(() => Promise.resolve()),
    maximize: vi.fn(),
    on: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      windowListeners.set(eventName, listener);
    }),
    once: vi.fn((eventName: string, listener: (...args: readonly unknown[]) => void) => {
      windowListeners.set(eventName, listener);
    }),
    restore: vi.fn(),
    setBackgroundColor: vi.fn(),
    setAutoHideCursor: vi.fn(),
    setFullScreen: vi.fn(),
    setOpacity: vi.fn(),
    setTitle: vi.fn(),
    setTitleBarOverlay: vi.fn(),
    setWindowButtonPosition: vi.fn(),
    show: vi.fn(),
    webContents,
  };

  return {
    window: window as unknown as Electron.BrowserWindow,
    raw: window,
    webContents,
    windowListeners,
  };
}

function makeMultiWindowTestLayer(options?: {
  readonly initialSettings?: DesktopAppSettings.DesktopSettings;
  readonly savedSessions?: Array<ReadonlyArray<DesktopAppSettings.DesktopSavedWindowState>>;
  readonly revealedWindows?: Electron.BrowserWindow[];
  readonly createdOptions?: Electron.BrowserWindowConstructorOptions[];
  readonly createdFakeWindows?: ReturnType<typeof makeFakeBrowserWindow>[];
}) {
  let settings = options?.initialSettings ?? DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS;
  let nextId = 1;

  const layerDesktopEnvironment = DesktopEnvironment.layer(environmentInput).pipe(
    Layer.provide(
      Layer.mergeAll(
        NodeServices.layer,
        DesktopConfig.layerTest({
          BOTTEGA_PORT: "3773",
          VITE_DEV_SERVER_URL: "http://127.0.0.1:5733",
        }),
      ),
    ),
  );

  const layerDesktopAppSettings = Layer.succeed(DesktopAppSettings.DesktopAppSettings, {
    get: Effect.sync(() => settings),
    load: Effect.sync(() => settings),
    setMainWindowBounds: (bounds, isMaximized) =>
      Effect.sync(() => {
        settings = { ...settings, mainWindowBounds: bounds, mainWindowMaximized: isMaximized };
        return { settings, changed: true };
      }),
    setWindowSession: (windows) =>
      Effect.sync(() => {
        options?.savedSessions?.push(windows);
        settings =
          windows.length > 0 ? { ...settings, windowSession: [...windows] } : { ...settings };
        return { settings, changed: true };
      }),
    setServerExposureMode: () => Effect.die("unexpected"),
    setTailscaleServe: () => Effect.die("unexpected"),
    setUpdateChannel: () => Effect.die("unexpected"),
    setWslBackendEnabled: () => Effect.die("unexpected"),
    setWslDistro: () => Effect.die("unexpected"),
    setWslOnly: () => Effect.die("unexpected"),
    setLocalEnvironmentEnabled: () => Effect.die("unexpected"),
    applyWslWindowsFallback: Effect.die("unexpected"),
    applyWslWindowsFallbackInMemory: Effect.die("unexpected"),
  } satisfies DesktopAppSettings.DesktopAppSettings["Service"]);

  const layerElectronWindow = Layer.effect(
    ElectronWindow.ElectronWindow,
    Effect.gen(function* () {
      const mainRef = yield* Ref.make<Option.Option<Electron.BrowserWindow>>(Option.none());
      const appWindows = new Set<Electron.BrowserWindow>();
      return ElectronWindow.ElectronWindow.of({
        create: (ctorOptions) =>
          Effect.sync(() => {
            options?.createdOptions?.push(ctorOptions);
            const fake = makeFakeBrowserWindow(nextId++, {
              x: ctorOptions.x ?? 100,
              y: ctorOptions.y ?? 80,
              width: ctorOptions.width ?? 1100,
              height: ctorOptions.height ?? 780,
            });
            options?.createdFakeWindows?.push(fake);
            return fake.window;
          }),
        main: Ref.get(mainRef),
        currentMainOrFirst: Ref.get(mainRef),
        focusedMainOrFirst: Ref.get(mainRef),
        setMain: (win) =>
          Effect.sync(() => {
            appWindows.add(win);
          }).pipe(Effect.andThen(Ref.set(mainRef, Option.some(win)))),
        clearMain: () => Ref.set(mainRef, Option.none()),
        registerAppWindow: (win) =>
          Effect.sync(() => {
            appWindows.add(win);
          }),
        unregisterAppWindow: (win) =>
          Effect.sync(() => {
            appWindows.delete(win);
          }),
        appWindowFromSender: (senderId) =>
          Effect.sync(() => {
            for (const candidate of appWindows) {
              if (candidate.webContents.id === senderId) return Option.some(candidate);
            }
            return Option.none();
          }),
        prepareReveal: () => Effect.succeed(false),
        reveal: (win) =>
          Effect.sync(() => {
            options?.revealedWindows?.push(win);
          }),
        sendAll: () => Effect.void,
        destroyAll: Effect.void,
        syncAllAppearance: () => Effect.void,
      });
    }),
  );

  return DesktopWindow.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(DesktopAssets.DesktopAssets, {
          iconPaths: Effect.succeed({
            ico: Option.none<string>(),
            icns: Option.none<string>(),
            png: Option.none<string>(),
          }),
          resolveResourcePath: () => Effect.succeed(Option.none<string>()),
        }),
        Layer.succeed(DesktopRendererHistory.DesktopRendererHistory, {
          register: () => Effect.void,
          recordMetrics: () => Effect.void,
          shutdown: Effect.void,
        }),
        layerDesktopEnvironment,
        layerDesktopAppSettings,
        Layer.mock(DesktopClientSettings.DesktopClientSettings)({ get: Effect.succeedNone }),
        Layer.succeed(DesktopServerExposure.DesktopServerExposure, {
          getState: Effect.die("unexpected"),
          backendConfig: Effect.succeed({
            port: 3773,
            bindHost: "127.0.0.1",
            httpBaseUrl: new URL("http://127.0.0.1:3773"),
            tailscaleServeEnabled: false,
            tailscaleServePort: 443,
          }),
          configureFromSettings: () => Effect.die("unexpected"),
          setMode: () => Effect.die("unexpected"),
          setTailscaleServeEnabled: () => Effect.die("unexpected"),
          getAdvertisedEndpoints: Effect.die("unexpected"),
        }),
        DesktopState.layer,
        Layer.mock(ElectronApp.ElectronApp)({ quit: Effect.void }),
        Layer.mock(ElectronPowerMonitor.ElectronPowerMonitor)({ onSimpleEvent: () => Effect.void }),
        Layer.succeed(ElectronMenu.ElectronMenu, {
          pasteAndMatchStyle: Effect.void,
          setApplicationMenu: () => Effect.void,
          popupTemplate: () => Effect.void,
          showContextMenu: () => Effect.succeedNone,
        }),
        Layer.succeed(ElectronShell.ElectronShell, {
          openExternal: () => Effect.succeed(true),
          openSystemSettings: () => Effect.succeed(true),
          copyText: () => Effect.void,
        }),
        Layer.succeed(ElectronTheme.ElectronTheme, {
          shouldUseDarkColors: Effect.succeed(false),
          setSource: () => Effect.void,
          onUpdated: () => Effect.void,
        }),
        layerElectronWindow,
        Layer.succeed(DesktopPrimaryPaste.DesktopPrimaryPaste, { enabled: true }),
        Layer.mock(PreviewPasskeys.PreviewPasskeys)({
          bridgeEnabled: false,
          installSessionHandlers: () => {},
          attachGuest: () => () => {},
        }),
        Layer.mock(PreviewManager.PreviewManager)({
          getBrowserSession: () => Effect.succeed({} as Electron.Session),
          setMainWindow: () => Effect.void,
          registerHostWindow: () => Effect.void,
          prepareWebview: () => Effect.void,
          isBrowserPartition: (partition) => partition.startsWith("persist:bottega-preview-"),
          getBrowserPartition: () => Effect.succeed("persist:bottega-preview-test"),
          reapplyZoom: () => Effect.void,
        }),
      ),
    ),
  );
}

describe("DesktopWindow multi-window orchestration", () => {
  it.effect(
    "creates focused thread pop-outs at tear-off coordinates, deduplicates focused windows, pins on top, widens when promoted to workspace, and docks back cleanly",
    () =>
      Effect.gen(function* () {
        const createdOptions: Electron.BrowserWindowConstructorOptions[] = [];
        const createdFakeWindows: ReturnType<typeof makeFakeBrowserWindow>[] = [];
        const revealedWindows: Electron.BrowserWindow[] = [];

        const desktopWindow = yield* DesktopWindow.DesktopWindow.pipe(
          Effect.provide(
            makeMultiWindowTestLayer({
              createdOptions,
              createdFakeWindows,
              revealedWindows,
            }),
          ),
        );

        const primary = yield* desktopWindow.createMain;
        assert.equal(createdFakeWindows.length, 1);
        createdFakeWindows[0]!.windowListeners.get("ready-to-show")?.();

        // Open a focused thread pop-out at a tear-off screen point.
        const firstPopout = yield* desktopWindow.openWindow!({
          mode: "focused",
          routePath: "/env-1/thread-7",
          screenPoint: { x: 900, y: 240 },
        });
        assert.isFalse(firstPopout.reused);
        assert.equal(createdFakeWindows.length, 2);

        const focusedFake = createdFakeWindows[1]!;
        focusedFake.windowListeners.get("ready-to-show")?.();
        revealedWindows.length = 0;
        const focusedOpts = createdOptions[1]!;
        assert.equal(focusedOpts.width, DesktopAppSettings.DEFAULT_FOCUSED_WINDOW_SIZE.width);
        assert.equal(focusedOpts.height, DesktopAppSettings.DEFAULT_FOCUSED_WINDOW_SIZE.height);
        assert.deepEqual(focusedFake.raw.loadURL.mock.calls[0], [
          "bottega-dev://app/#/env-1/thread-7",
        ]);

        const stateBefore = yield* desktopWindow.getWindowStateBySender!(
          focusedFake.webContents.id,
        );
        assert.equal(stateBefore?.mode, "focused");
        assert.isFalse(stateBefore?.isPrimary ?? true);

        // Opening the same thread in focused mode reuses & reveals the existing pop-out window.
        const duplicateAttempt = yield* desktopWindow.openWindow!({
          mode: "focused",
          routePath: "/env-1/thread-7",
        });
        assert.isTrue(duplicateAttempt.reused);
        assert.equal(duplicateAttempt.windowId, firstPopout.windowId);
        assert.equal(createdFakeWindows.length, 2);
        assert.isTrue(revealedWindows.includes(focusedFake.window));

        // Pinning Always-on-Top updates native window flag and state.
        const pinnedState = yield* desktopWindow.setWindowAlwaysOnTopBySender!(
          focusedFake.webContents.id,
          true,
        );
        assert.isTrue(pinnedState?.alwaysOnTop ?? false);
        assert.equal(focusedFake.raw.setAlwaysOnTop.mock.calls.length, 1);

        // Promoting a narrow focused window to a full workspace widens it cleanly.
        const promotedState = yield* desktopWindow.setWindowModeBySender!(
          focusedFake.webContents.id,
          "workspace",
        );
        assert.equal(promotedState?.mode, "workspace");
        assert.equal(focusedFake.raw.setBounds.mock.calls.length, 1);
        assert.isTrue((focusedFake.raw.setBounds.mock.calls[0]?.[0]?.width ?? 0) >= 920);

        // Open another focused thread window and dock it back to the primary workspace window.
        yield* desktopWindow.openWindow!({
          mode: "focused",
          routePath: "/env-1/thread-88",
        });
        const secondFocused = createdFakeWindows[2]!;
        const docked = yield* desktopWindow.dockBackBySender!(
          secondFocused.webContents.id,
          "/env-1/thread-88",
        );
        assert.isTrue(docked);
        assert.deepEqual(createdFakeWindows[0]!.webContents.send.mock.calls.at(-1), [
          DESKTOP_WINDOW_NAVIGATE_REQUEST_CHANNEL,
          "/env-1/thread-88",
        ]);
        assert.isTrue(revealedWindows.includes(primary));
        assert.equal(secondFocused.raw.close.mock.calls.length, 1);
      }),
  );

  it.effect("restores persisted multi-window session topology on startup", () =>
    Effect.gen(function* () {
      const createdFakeWindows: ReturnType<typeof makeFakeBrowserWindow>[] = [];

      const desktopWindow = yield* DesktopWindow.DesktopWindow.pipe(
        Effect.provide(
          makeMultiWindowTestLayer({
            createdFakeWindows,
            initialSettings: {
              ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
              windowSession: [
                {
                  mode: "workspace",
                  bounds: { x: 40, y: 40, width: 1200, height: 820 },
                  isMaximized: false,
                  alwaysOnTop: false,
                  routePath: "/env-1/thread-main",
                  projectScopeKeys: ["project-a"],
                  customGroupId: null,
                },
                {
                  mode: "focused",
                  bounds: { x: 880, y: 120, width: 560, height: 720 },
                  isMaximized: false,
                  alwaysOnTop: true,
                  routePath: "/env-1/thread-side",
                  projectScopeKeys: [],
                  customGroupId: null,
                },
              ],
            },
          }),
        ),
      );

      yield* desktopWindow.createMain;
      yield* Effect.yieldNow;

      assert.equal(createdFakeWindows.length, 2);
      assert.deepEqual(createdFakeWindows[0]!.raw.loadURL.mock.calls[0], [
        "bottega-dev://app/#/env-1/thread-main",
      ]);
      assert.deepEqual(createdFakeWindows[1]!.raw.loadURL.mock.calls[0], [
        "bottega-dev://app/#/env-1/thread-side",
      ]);

      const restoredSecondary = yield* desktopWindow.getWindowStateBySender!(
        createdFakeWindows[1]!.webContents.id,
      );
      assert.equal(restoredSecondary?.mode, "focused");
      assert.isTrue(restoredSecondary?.alwaysOnTop ?? false);
    }),
  );
});
