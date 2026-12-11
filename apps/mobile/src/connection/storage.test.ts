import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: vi.fn(),
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
}));

import {
  ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
} from "@renaissancemind/client-runtime/platform";
import * as Schema from "effect/Schema";
import {
  CONNECTION_CATALOG_KEY,
  LEGACY_CONNECTION_CATALOG_KEY,
  LEGACY_CONNECTIONS_KEY,
  LEGACY_T3CODE_CONNECTIONS_KEY,
  make,
} from "./catalog-store";
import { migrateLegacyConnectionCatalog } from "./migration";
import * as MobileSecureStorage from "../persistence/mobile-secure-storage";

function makeStorage(initial: Readonly<Record<string, string>>) {
  const values = new Map(Object.entries(initial));
  const deleted: Array<string> = [];
  const storage = MobileSecureStorage.MobileSecureStorage.of({
    getItem: (key) => Effect.sync(() => values.get(key) ?? null),
    setItem: (key, value) =>
      Effect.sync(() => {
        values.set(key, value);
      }),
    removeItem: (key) =>
      Effect.sync(() => {
        deleted.push(key);
        values.delete(key);
      }),
  });
  return { deleted, storage, values };
}

describe("mobile connection catalog storage", () => {
  it.effect("recovers from a corrupt current catalog", () =>
    Effect.gen(function* () {
      const memory = makeStorage({
        [CONNECTION_CATALOG_KEY]: "{not-json",
      });
      const catalog = yield* make().pipe(
        Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
      );

      expect((yield* catalog.read).targets).toEqual([]);
      expect(memory.deleted).toEqual([CONNECTION_CATALOG_KEY]);
    }),
  );

  it.effect("replaces and removes a corrupt legacy catalog", () =>
    Effect.gen(function* () {
      const memory = makeStorage({
        [LEGACY_CONNECTIONS_KEY]: JSON.stringify({ connections: [{ invalid: true }] }),
      });
      const catalog = yield* make().pipe(
        Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
      );

      expect((yield* catalog.read).targets).toEqual([]);
      expect(memory.deleted).toEqual([LEGACY_CONNECTIONS_KEY]);
      expect(memory.values.has(CONNECTION_CATALOG_KEY)).toBe(true);
    }),
  );

  it.effect("falls back to valid legacy data when the current catalog is corrupt", () =>
    Effect.gen(function* () {
      const memory = makeStorage({
        [CONNECTION_CATALOG_KEY]: "{not-json",
        [LEGACY_CONNECTIONS_KEY]: JSON.stringify({
          connections: [
            {
              environmentId: "legacy-environment",
              environmentLabel: "Legacy",
              pairingUrl: "https://legacy.example.test/pair",
              displayUrl: "https://legacy.example.test",
              httpBaseUrl: "https://legacy.example.test",
              wsBaseUrl: "wss://legacy.example.test",
              bearerToken: "legacy-token",
              authenticationMethod: "bearer",
            },
          ],
        }),
      });
      const catalog = yield* make().pipe(
        Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
      );

      expect((yield* catalog.read).targets).toHaveLength(1);
      expect(memory.deleted).toEqual([CONNECTION_CATALOG_KEY, LEGACY_CONNECTIONS_KEY]);

      yield* catalog.update((document) => document);
      expect(memory.values.has(CONNECTION_CATALOG_KEY)).toBe(true);
      expect(memory.values.has(LEGACY_CONNECTIONS_KEY)).toBe(false);
    }),
  );

  it.effect(
    "migrates a legacy t3code v1 catalog when the bottega catalog is missing or empty",
    () =>
      Effect.gen(function* () {
        const encodeCatalogJson = Schema.encodeEffect(
          Schema.fromJsonString(ConnectionCatalogDocument),
        );
        const seededCatalog = yield* migrateLegacyConnectionCatalog(
          JSON.stringify({
            connections: [
              {
                environmentId: "mac-studio",
                environmentLabel: "Mac Studio",
                pairingUrl: "http://192.168.1.10:3773/pair",
                displayUrl: "http://192.168.1.10:3773",
                httpBaseUrl: "http://192.168.1.10:3773",
                wsBaseUrl: "ws://192.168.1.10:3773",
                bearerToken: "secret-token",
                authenticationMethod: "bearer",
              },
            ],
          }),
        );
        const legacyDocument = yield* encodeCatalogJson(seededCatalog);
        const emptyDocument = yield* encodeCatalogJson(EMPTY_CONNECTION_CATALOG_DOCUMENT);
        const memory = makeStorage({
          [CONNECTION_CATALOG_KEY]: emptyDocument,
          [LEGACY_CONNECTION_CATALOG_KEY]: legacyDocument,
        });
        const catalog = yield* make().pipe(
          Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
        );

        const loaded = yield* catalog.read;
        expect(loaded.targets).toHaveLength(1);
        expect(loaded.targets[0]?.environmentId).toBe("mac-studio");
        expect(memory.values.has(CONNECTION_CATALOG_KEY)).toBe(true);
        expect(memory.values.has(LEGACY_CONNECTION_CATALOG_KEY)).toBe(false);
      }),
  );

  it.effect("migrates a legacy t3code.connections v0 catalog", () =>
    Effect.gen(function* () {
      const memory = makeStorage({
        [LEGACY_T3CODE_CONNECTIONS_KEY]: JSON.stringify({
          connections: [
            {
              environmentId: "legacy-v0",
              environmentLabel: "Legacy V0",
              pairingUrl: "https://legacy-v0.example.test/pair",
              displayUrl: "https://legacy-v0.example.test",
              httpBaseUrl: "https://legacy-v0.example.test",
              wsBaseUrl: "wss://legacy-v0.example.test",
              bearerToken: "token-v0",
              authenticationMethod: "bearer",
            },
          ],
        }),
      });
      const catalog = yield* make().pipe(
        Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
      );

      expect((yield* catalog.read).targets).toHaveLength(1);
      expect(memory.deleted).toEqual([LEGACY_T3CODE_CONNECTIONS_KEY]);
      expect(memory.values.has(CONNECTION_CATALOG_KEY)).toBe(true);
    }),
  );
});
