import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Electron from "electron";
import { assert, it } from "@effect/vitest";
import { vi } from "vite-plus/test";

vi.mock("electron", () => ({}));

import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopIpc from "./DesktopIpc.ts";

it.effect("answers only the main window's top frame", () =>
  Effect.gen(function* () {
    const mainFrame = {};
    const invoke = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
    const sync = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
    const ipc = yield* DesktopIpc.DesktopIpc.pipe(
      Effect.provide(
        DesktopIpc.layer({
          removeHandler: (channel) => void invoke.delete(channel),
          handle: (channel, listener) => void invoke.set(channel, listener),
          removeAllListeners: (channel) => void sync.delete(channel),
          on: (channel, listener) => void sync.set(channel, listener),
        }).pipe(
          Layer.provide(
            Layer.mock(ElectronWindow.ElectronWindow, {
              main: Effect.succeedSome({
                webContents: { id: 1, mainFrame },
              } as unknown as Electron.BrowserWindow),
            }),
          ),
        ),
      ),
    );
    yield* ipc.handle(
      DesktopIpc.makeIpcMethod({
        channel: "token",
        payload: Schema.Void,
        result: Schema.String,
        handler: () => Effect.succeed("secret"),
      }),
    );
    yield* ipc.handleSync({ channel: "token-sync", handler: () => Effect.succeed("secret") });

    const senders = {
      app: { sender: { id: 1 }, senderFrame: mainFrame },
      appSubframe: { sender: { id: 1 }, senderFrame: {} },
      previewGuest: { sender: { id: 2 }, senderFrame: {} },
    };
    const results: Record<string, unknown> = {};
    for (const [name, sender] of Object.entries(senders)) {
      const event = { ...sender, returnValue: "unset" as unknown };
      sync.get("token-sync")!(event);
      results[name] = [
        yield* Effect.promise(() =>
          Promise.resolve(invoke.get("token")!(sender, undefined)).catch(() => "rejected"),
        ),
        event.returnValue,
      ];
    }
    assert.deepEqual(results, {
      app: ["secret", "secret"],
      appSubframe: ["rejected", undefined],
      previewGuest: ["rejected", undefined],
    });
  }),
);

it.effect(
  "answers registered secondary app windows while still rejecting subframes and guests",
  () =>
    Effect.gen(function* () {
      const primaryFrame = {};
      const secondaryFrame = {};
      const invoke = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
      const sync = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
      const primaryWindow = {
        isDestroyed: () => false,
        webContents: { id: 1, mainFrame: primaryFrame },
      } as unknown as Electron.BrowserWindow;
      const secondaryWindow = {
        isDestroyed: () => false,
        webContents: { id: 2, mainFrame: secondaryFrame },
      } as unknown as Electron.BrowserWindow;
      const ipc = yield* DesktopIpc.DesktopIpc.pipe(
        Effect.provide(
          DesktopIpc.layer({
            removeHandler: (channel) => void invoke.delete(channel),
            handle: (channel, listener) => void invoke.set(channel, listener),
            removeAllListeners: (channel) => void sync.delete(channel),
            on: (channel, listener) => void sync.set(channel, listener),
          }).pipe(
            Layer.provide(
              Layer.effect(
                ElectronWindow.ElectronWindow,
                Effect.gen(function* () {
                  const service = yield* ElectronWindow.make;
                  yield* service.setMain(primaryWindow);
                  yield* service.registerAppWindow?.(secondaryWindow) ?? Effect.void;
                  return service;
                }),
              ).pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "darwin"))),
            ),
          ),
        ),
      );
      yield* ipc.handle(
        DesktopIpc.makeIpcMethod({
          channel: "token",
          payload: Schema.Void,
          result: Schema.String,
          handler: (_input, event) => Effect.succeed(`ok:${event?.sender.id ?? 0}`),
        }),
      );
      yield* ipc.handleSync({
        channel: "token-sync",
        handler: (event) => Effect.succeed(`sync:${event?.sender.id ?? 0}`),
      });

      const senders = {
        primary: { sender: { id: 1 }, senderFrame: primaryFrame },
        secondary: { sender: { id: 2 }, senderFrame: secondaryFrame },
        secondarySubframe: { sender: { id: 2 }, senderFrame: {} },
        previewGuest: { sender: { id: 3 }, senderFrame: {} },
      };
      const results: Record<string, unknown> = {};
      for (const [name, sender] of Object.entries(senders)) {
        const event = { ...sender, returnValue: "unset" as unknown };
        sync.get("token-sync")!(event);
        results[name] = [
          yield* Effect.promise(() =>
            Promise.resolve(invoke.get("token")!(sender, undefined)).catch(() => "rejected"),
          ),
          event.returnValue,
        ];
      }
      assert.deepEqual(results, {
        primary: ["ok:1", "sync:1"],
        secondary: ["ok:2", "sync:2"],
        secondarySubframe: ["rejected", undefined],
        previewGuest: ["rejected", undefined],
      });
    }),
);
