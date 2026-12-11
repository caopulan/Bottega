import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterAll, vi } from "vite-plus/test";

const sqliteState = vi.hoisted(() => {
  vi.stubEnv("EXPO_OS", "ios");
  return {
    openDb: vi.fn(),
    deleteDb: vi.fn(async (_name: string) => {}),
    defaultDatabaseDirectory: undefined as string | undefined,
  };
});
const openDb = sqliteState.openDb;
afterAll(() => vi.unstubAllEnvs());

vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: sqliteState.openDb,
  openDatabaseSync: sqliteState.openDb,
  deleteDatabaseAsync: sqliteState.deleteDb,
  get defaultDatabaseDirectory() {
    return sqliteState.defaultDatabaseDirectory;
  },
}));

vi.mock("expo-file-system", () => ({
  Paths: { document: { uri: "file:///tmp" } },
  File: class MockFile {
    readonly exists: boolean;
    constructor(base: string | { uri: string }, ...segments: Array<string>) {
      const baseUri = typeof base === "string" ? base : base.uri;
      const basePath = baseUri.startsWith("file://")
        ? decodeURI(baseUri.slice("file://".length))
        : baseUri;
      this.exists = NodeFS.existsSync(NodePath.join(basePath, ...segments));
    }
  },
}));

import * as MobileDatabase from "./mobile-database";

describe("offline pull request cache", () => {
  const environmentId = "cached-environment" as import("@renaissancemind/contracts").EnvironmentId;
  const otherEnvironment =
    "other-environment" as import("@renaissancemind/contracts").EnvironmentId;

  function sqliteDatabase(path = ":memory:") {
    const sqlite = new NodeSqlite.DatabaseSync(path);
    if (path === ":memory:") sqlite.exec("PRAGMA user_version = 1");
    const database = {
      execSync: (sql: string) => sqlite.exec(sql),
      getFirstSync: (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).get(...args),
      execAsync: async (sql: string) => {
        sqlite.exec(sql);
      },
      runAsync: async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).run(...args),
      getFirstAsync: async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).get(...args),
      getAllAsync: async (sql: string, ...args: Array<string | number>) =>
        sqlite.prepare(sql).all(...args),
      withExclusiveTransactionAsync: async (run: (transaction: unknown) => Promise<void>) => {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          await run(database);
          sqlite.exec("COMMIT");
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      },
      closeAsync: async () => {
        sqlite.close();
      },
    };
    openDb.mockReturnValueOnce(database);
    return sqlite;
  }

  it.effect("restores saved records and clears them with the environment", () =>
    Effect.gen(function* () {
      yield* Effect.sync(() => sqliteDatabase());
      const database = yield* MobileDatabase.make;
      yield* database.saveCache(environmentId, "pull-request", "v1:list", 1, '{"entries":[]}');
      yield* database.saveCache(otherEnvironment, "pull-request", "v1:list", 1, "other");
      expect(yield* database.loadCache(environmentId, "pull-request", "v1:list")).toEqual(
        Option.some('{"entries":[]}'),
      );
      yield* database.clearEnvironmentCache(environmentId);
      expect((yield* database.loadCache(environmentId, "pull-request", "v1:list"))._tag).toBe(
        "None",
      );
      expect((yield* database.loadCache(otherEnvironment, "pull-request", "v1:list"))._tag).toBe(
        "Some",
      );
    }),
  );
  it.effect(
    "can reopen a readable iOS cache while another SQLite connection holds the writer",
    () =>
      Effect.gen(function* () {
        const dir = yield* Effect.acquireRelease(
          Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-reopen-cache-"))),
          (dir) => Effect.sync(() => NodeFS.rmSync(dir, { recursive: true, force: true })),
        );
        const path = NodePath.join(dir, "cache.db");
        sqliteDatabase(path);
        yield* Effect.scoped(
          Effect.gen(function* () {
            const database = yield* MobileDatabase.make;
            yield* database.savePreferencesJson('{"locale":"zh"}', 1);
          }),
        );
        const writer = yield* Effect.acquireRelease(
          Effect.sync(() => new NodeSqlite.DatabaseSync(path)),
          (connection) => Effect.sync(() => connection.close()),
        );
        writer.exec("BEGIN IMMEDIATE");
        sqliteDatabase(path);
        const reopened = yield* MobileDatabase.make;
        expect(yield* reopened.loadPreferencesJson).toEqual(
          Option.some({ payload: '{"locale":"zh"}', updatedAt: 1 }),
        );
      }),
  );

  it.effect(
    "migrates legacy t3code-client.db preferences and cache into an existing bottega-client.db",
    () =>
      Effect.gen(function* () {
        const dir = yield* Effect.acquireRelease(
          Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-migrate-db-"))),
          (dir) =>
            Effect.sync(() => {
              sqliteState.defaultDatabaseDirectory = undefined;
              NodeFS.rmSync(dir, { recursive: true, force: true });
            }),
        );
        const legacyPath = NodePath.join(dir, "t3code-client.db");
        const bottegaPath = NodePath.join(dir, "bottega-client.db");

        // Seed legacy t3code-client.db with user preferences and cached data.
        const legacySeed = new NodeSqlite.DatabaseSync(legacyPath);
        legacySeed.exec(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE client_cache (
            environment_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            cache_key TEXT NOT NULL,
            schema_version INTEGER NOT NULL,
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (environment_id, kind, cache_key)
          ) WITHOUT ROWID;
          CREATE TABLE client_preferences (
            singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          );
        `);
        legacySeed
          .prepare(
            "INSERT INTO client_preferences (singleton, payload, updated_at) VALUES (1, ?, ?)",
          )
          .run(JSON.stringify({ locale: "zh", themeId: "catppuccin" }), 100);
        legacySeed
          .prepare(
            "INSERT INTO client_cache (environment_id, kind, cache_key, schema_version, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .run(environmentId, "shell", "v1:shell", 1, '{"threads":["t1"]}', 100);
        legacySeed.close();

        // Simulate an already-created bottega-client.db from an empty launch that only wrote a push flag.
        const currentSeed = new NodeSqlite.DatabaseSync(bottegaPath);
        currentSeed.exec(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE client_cache (
            environment_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            cache_key TEXT NOT NULL,
            schema_version INTEGER NOT NULL,
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (environment_id, kind, cache_key)
          ) WITHOUT ROWID;
          CREATE INDEX client_cache_environment_updated ON client_cache (environment_id, updated_at DESC);
          CREATE TABLE client_preferences (
            singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          );
          PRAGMA user_version = 1;
        `);
        currentSeed
          .prepare(
            "INSERT INTO client_preferences (singleton, payload, updated_at) VALUES (1, ?, ?)",
          )
          .run(JSON.stringify({ privatePushEnabled: true }), 200);
        currentSeed.close();

        sqliteState.defaultDatabaseDirectory = dir;
        sqliteState.deleteDb.mockImplementationOnce(async (name: string) => {
          NodeFS.rmSync(NodePath.join(dir, name), { force: true });
        });
        sqliteDatabase(bottegaPath);
        sqliteDatabase(legacyPath);

        const migrated = yield* MobileDatabase.make;
        const prefs = yield* migrated.loadPreferencesJson;
        expect(Option.isSome(prefs)).toBe(true);
        if (Option.isSome(prefs)) {
          expect(JSON.parse(prefs.value.payload)).toEqual({
            locale: "zh",
            themeId: "catppuccin",
            privatePushEnabled: true,
          });
          expect(prefs.value.updatedAt).toBe(200);
        }
        expect(yield* migrated.loadCache(environmentId, "shell", "v1:shell")).toEqual(
          Option.some('{"threads":["t1"]}'),
        );
        expect(NodeFS.existsSync(legacyPath)).toBe(false);
      }),
  );
});
