import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { afterAll, vi } from "vite-plus/test";

const openDb = vi.hoisted(() => {
  vi.stubEnv("EXPO_OS", "ios");
  return vi.fn();
});
afterAll(() => vi.unstubAllEnvs());

vi.mock("expo-sqlite", () => ({ openDatabaseAsync: openDb, openDatabaseSync: openDb }));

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
});
