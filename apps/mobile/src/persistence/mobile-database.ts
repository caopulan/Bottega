import type { EnvironmentId } from "@renaissancemind/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { SQLiteDatabase } from "expo-sqlite";

const IS_IOS = process.env.EXPO_OS === "ios";

const DATABASE_NAME = "bottega-client.db";
const LEGACY_DATABASE_NAME = "t3code-client.db";
const DATABASE_SCHEMA_VERSION = 1;

function parseJsonRecord(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function mergeLegacyPreferencesJson(
  legacy: StoredPreferencesJson,
  current: StoredPreferencesJson | null | undefined,
): StoredPreferencesJson {
  if (!current) return legacy;
  const legacyRecord = parseJsonRecord(legacy.payload);
  const currentRecord = parseJsonRecord(current.payload);
  if (!legacyRecord) return current;
  if (!currentRecord) return legacy;
  return {
    payload: JSON.stringify({ ...legacyRecord, ...currentRecord }),
    updatedAt: Math.max(legacy.updatedAt, current.updatedAt),
  };
}

async function hasLegacyDatabase(SQLite: typeof import("expo-sqlite")): Promise<boolean> {
  try {
    const { File, Paths } = await import("expo-file-system");
    const directory = SQLite.defaultDatabaseDirectory;
    const legacyFile =
      typeof directory === "string" && directory.length > 0
        ? new File(
            directory.startsWith("file://") ? directory : `file://${encodeURI(directory)}`,
            LEGACY_DATABASE_NAME,
          )
        : new File(Paths.document, "SQLite", LEGACY_DATABASE_NAME);
    return legacyFile.exists;
  } catch {
    return false;
  }
}

async function migrateLegacyDatabaseIfPresent(
  SQLite: typeof import("expo-sqlite"),
  database: SQLiteDatabase,
): Promise<void> {
  if (!(await hasLegacyDatabase(SQLite))) return;
  try {
    const legacyDatabase = await SQLite.openDatabaseAsync(LEGACY_DATABASE_NAME);
    try {
      const tables = await legacyDatabase.getAllAsync<{ readonly name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('client_preferences', 'client_cache')",
      );
      const hasPreferences = tables.some((table) => table.name === "client_preferences");
      const hasCache = tables.some((table) => table.name === "client_cache");
      const legacyPreferences = hasPreferences
        ? await legacyDatabase.getFirstAsync<StoredPreferencesJson>(
            "SELECT payload, updated_at AS updatedAt FROM client_preferences WHERE singleton = 1",
          )
        : null;
      const legacyCacheRows = hasCache
        ? await legacyDatabase.getAllAsync<{
            readonly environment_id: string;
            readonly kind: string;
            readonly cache_key: string;
            readonly schema_version: number;
            readonly payload: string;
            readonly updated_at: number;
          }>(
            "SELECT environment_id, kind, cache_key, schema_version, payload, updated_at FROM client_cache",
          )
        : [];
      if (legacyPreferences !== null || legacyCacheRows.length > 0) {
        await database.withExclusiveTransactionAsync(async (transaction) => {
          if (legacyPreferences !== null) {
            const currentPreferences = await transaction.getFirstAsync<StoredPreferencesJson>(
              "SELECT payload, updated_at AS updatedAt FROM client_preferences WHERE singleton = 1",
            );
            const merged = mergeLegacyPreferencesJson(legacyPreferences, currentPreferences);
            await transaction.runAsync(
              `INSERT INTO client_preferences (singleton, payload, updated_at)
               VALUES (1, ?, ?)
               ON CONFLICT (singleton) DO UPDATE SET
                 payload = excluded.payload,
                 updated_at = excluded.updated_at`,
              merged.payload,
              merged.updatedAt,
            );
          }
          for (const row of legacyCacheRows) {
            await transaction.runAsync(
              `INSERT OR IGNORE INTO client_cache
                 (environment_id, kind, cache_key, schema_version, payload, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)`,
              row.environment_id,
              row.kind,
              row.cache_key,
              row.schema_version,
              row.payload,
              row.updated_at,
            );
          }
        });
      }
    } finally {
      await legacyDatabase.closeAsync().catch(() => {});
    }
    if (typeof SQLite.deleteDatabaseAsync === "function") {
      await SQLite.deleteDatabaseAsync(LEGACY_DATABASE_NAME);
    }
  } catch (cause) {
    console.warn("[mobile-database] legacy migration deferred", cause);
  }
}

export const ClientCacheKind = Schema.Literals([
  "shell",
  "thread",
  "server-config",
  "vcs-refs",
  "project-favicon",
  "pull-request",
]);
export type ClientCacheKind = typeof ClientCacheKind.Type;

export interface ClientCacheSummaryRow {
  readonly environmentId: EnvironmentId;
  readonly kind: ClientCacheKind;
  readonly recordCount: number;
  readonly payloadBytes: number;
}

export interface StoredPreferencesJson {
  readonly payload: string;
  readonly updatedAt: number;
}

const ClientCacheSummaryRows = Schema.Array(
  Schema.Struct({
    environmentId: Schema.String,
    kind: ClientCacheKind,
    recordCount: Schema.Number,
    payloadBytes: Schema.Number,
  }),
);

const MobileDatabaseOperation = Schema.Literals([
  "open",
  "close",
  "migrate",
  "load-cache",
  "list-cache",
  "save-cache",
  "remove-cache",
  "clear-cache-kind",
  "clear-environment-cache",
  "clear-all-caches",
  "inspect-caches",
  "load-preferences",
  "save-preferences",
]);

export class MobileDatabaseError extends Schema.TaggedError<MobileDatabaseError>()(
  "MobileDatabaseError",
  {
    operation: MobileDatabaseOperation,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Mobile database operation failed: ${this.operation}.`;
  }
}

function databaseError(operation: typeof MobileDatabaseOperation.Type) {
  return (cause: unknown) => new MobileDatabaseError({ operation, cause });
}

export class MobileDatabase extends Context.Service<
  MobileDatabase,
  {
    readonly loadCache: (
      environmentId: EnvironmentId,
      kind: ClientCacheKind,
      cacheKey: string,
    ) => Effect.Effect<Option.Option<string>, MobileDatabaseError>;
    readonly listCache: (
      kind: ClientCacheKind,
    ) => Effect.Effect<ReadonlyArray<string>, MobileDatabaseError>;
    readonly saveCache: (
      environmentId: EnvironmentId,
      kind: ClientCacheKind,
      cacheKey: string,
      schemaVersion: number,
      payload: string,
    ) => Effect.Effect<void, MobileDatabaseError>;
    readonly removeCache: (
      environmentId: EnvironmentId,
      kind: ClientCacheKind,
      cacheKey: string,
    ) => Effect.Effect<void, MobileDatabaseError>;
    readonly clearCacheKind: (
      environmentId: EnvironmentId,
      kind: ClientCacheKind,
    ) => Effect.Effect<void, MobileDatabaseError>;
    readonly clearEnvironmentCache: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<void, MobileDatabaseError>;
    readonly clearAllCaches: Effect.Effect<void, MobileDatabaseError>;
    readonly inspectCaches: Effect.Effect<
      ReadonlyArray<ClientCacheSummaryRow>,
      MobileDatabaseError
    >;
    readonly loadPreferencesJson: Effect.Effect<
      Option.Option<StoredPreferencesJson>,
      MobileDatabaseError
    >;
    readonly savePreferencesJson: (
      payload: string,
      updatedAt: number,
    ) => Effect.Effect<void, MobileDatabaseError>;
  }
>()("@renaissancemind/mobile/persistence/mobile-database/MobileDatabase") {}

const makeAvailable = Effect.gen(function* () {
  const SQLite = yield* Effect.tryPromise({
    try: () => import("expo-sqlite"),
    catch: databaseError("open"),
  });
  const database = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: async () =>
        IS_IOS && typeof SQLite.openDatabaseSync === "function"
          ? SQLite.openDatabaseSync(DATABASE_NAME)
          : SQLite.openDatabaseAsync(DATABASE_NAME),
      catch: databaseError("open"),
    }),
    (openDatabase) =>
      Effect.tryPromise({
        try: () => openDatabase.closeAsync(),
        catch: databaseError("close"),
      }).pipe(Effect.ignore),
  );

  yield* Effect.tryPromise({
    try: async () => {
      let initialized = false;
      // A complete cache can reopen without taking the SQLite writer lock. Check the tables
      // too so a partial schema with a version marker is still repaired.
      if (IS_IOS && typeof database.getFirstSync === "function") {
        const current = database.getFirstSync<{ ready: number }>(
          `SELECT 1 AS ready FROM pragma_user_version, pragma_journal_mode
           WHERE user_version = ? AND journal_mode = 'wal'
             AND (SELECT count(*) FROM sqlite_schema WHERE name IN
               ('client_cache', 'client_cache_environment_updated', 'client_preferences')) = 3`,
          DATABASE_SCHEMA_VERSION,
        );
        if (current) {
          database.execSync("PRAGMA foreign_keys = ON");
          initialized = true;
        }
      }
      if (!initialized) {
        await database.execAsync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
        const schema = await database.getFirstAsync<{ readonly user_version: number }>(
          "PRAGMA user_version",
        );
        await database.withExclusiveTransactionAsync(async (transaction) => {
          await transaction.execAsync(`
              CREATE TABLE IF NOT EXISTS client_cache (
                environment_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                cache_key TEXT NOT NULL,
                schema_version INTEGER NOT NULL,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (environment_id, kind, cache_key)
              ) WITHOUT ROWID;

              CREATE INDEX IF NOT EXISTS client_cache_environment_updated
                ON client_cache (environment_id, updated_at DESC);

              CREATE TABLE IF NOT EXISTS client_preferences (
                singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL
              );
            `);
        });
        if ((schema?.user_version ?? 0) < DATABASE_SCHEMA_VERSION) {
          await database.execAsync(`PRAGMA user_version = ${DATABASE_SCHEMA_VERSION};`);
        }
      }
      await migrateLegacyDatabaseIfPresent(SQLite, database);
    },
    catch: databaseError("migrate"),
  });

  const readPreferencesSql =
    "SELECT payload, updated_at AS updatedAt FROM client_preferences WHERE singleton = 1";

  return MobileDatabase.of({
    loadCache: Effect.fn("MobileDatabase.loadCache")(function* (environmentId, kind, cacheKey) {
      const now = yield* Clock.currentTimeMillis;
      const row = yield* Effect.tryPromise({
        try: () =>
          database.getFirstAsync<{ readonly payload: string }>(
            `SELECT payload
                     FROM client_cache
                     WHERE environment_id = ? AND kind = ? AND cache_key = ?
                       AND (kind != 'pull-request' OR updated_at >= ?)`,
            environmentId,
            kind,
            cacheKey,
            now - 30 * 24 * 60 * 60_000,
          ),
        catch: databaseError("load-cache"),
      });
      return Option.fromNullishOr(row?.payload);
    }),
    listCache: Effect.fn("MobileDatabase.listCache")((kind) =>
      Effect.tryPromise({
        try: () =>
          database.getAllAsync<{ readonly payload: string }>(
            "SELECT payload FROM client_cache WHERE kind = ? ORDER BY updated_at",
            kind,
          ),
        catch: databaseError("list-cache"),
      }).pipe(Effect.map((rows) => rows.map((row) => row.payload))),
    ),
    saveCache: Effect.fn("MobileDatabase.saveCache")(
      (environmentId, kind, cacheKey, schemaVersion, payload) =>
        Effect.tryPromise({
          try: async () => {
            // Bound offline PR caches to 32 MiB and 256 responses per environment; reject huge diffs that would evict everything.
            if (
              kind === "pull-request" &&
              new TextEncoder().encode(payload).length > 4 * 1024 * 1024
            )
              return;
            const save = async (transaction: SQLiteDatabase) => {
              await transaction.runAsync(
                `INSERT INTO client_cache
                  (environment_id, kind, cache_key, schema_version, payload, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (environment_id, kind, cache_key) DO UPDATE SET
                   schema_version = excluded.schema_version,
                   payload = excluded.payload,
                   updated_at = excluded.updated_at`,
                environmentId,
                kind,
                cacheKey,
                schemaVersion,
                payload,
                Date.now(),
              );
              if (kind === "pull-request") {
                await transaction.runAsync(
                  `DELETE FROM client_cache WHERE environment_id = ? AND kind = 'pull-request'
                   AND cache_key IN (
                     SELECT cache_key FROM (
                       SELECT cache_key, updated_at,
                         ROW_NUMBER() OVER (ORDER BY updated_at DESC, cache_key) AS position,
                         SUM(LENGTH(CAST(payload AS BLOB))) OVER (
                           ORDER BY updated_at DESC, cache_key
                         ) AS total_bytes
                       FROM client_cache WHERE environment_id = ? AND kind = 'pull-request'
                     ) WHERE position > 256 OR total_bytes > 33554432 OR updated_at < ?
                   )`,
                  environmentId,
                  environmentId,
                  Date.now() - 30 * 24 * 60 * 60_000,
                );
              }
            };
            await save(database);
          },
          catch: databaseError("save-cache"),
        }).pipe(Effect.asVoid),
    ),
    removeCache: Effect.fn("MobileDatabase.removeCache")((environmentId, kind, cacheKey) =>
      Effect.tryPromise({
        try: () =>
          database.runAsync(
            `DELETE FROM client_cache
                     WHERE environment_id = ? AND kind = ? AND cache_key = ?`,
            environmentId,
            kind,
            cacheKey,
          ),
        catch: databaseError("remove-cache"),
      }).pipe(Effect.asVoid),
    ),
    clearCacheKind: Effect.fn("MobileDatabase.clearCacheKind")((environmentId, kind) =>
      Effect.tryPromise({
        try: () =>
          database.runAsync(
            "DELETE FROM client_cache WHERE environment_id = ? AND kind = ?",
            environmentId,
            kind,
          ),
        catch: databaseError("clear-cache-kind"),
      }).pipe(Effect.asVoid),
    ),
    clearEnvironmentCache: Effect.fn("MobileDatabase.clearEnvironmentCache")((environmentId) =>
      Effect.tryPromise({
        try: () =>
          database.runAsync("DELETE FROM client_cache WHERE environment_id = ?", environmentId),
        catch: databaseError("clear-environment-cache"),
      }).pipe(Effect.asVoid),
    ),
    clearAllCaches: Effect.tryPromise({
      try: () => database.runAsync("DELETE FROM client_cache"),
      catch: databaseError("clear-all-caches"),
    }).pipe(Effect.asVoid),
    inspectCaches: Effect.tryPromise({
      try: () =>
        database.getAllAsync<unknown>(`
                SELECT
                  environment_id AS environmentId,
                  kind,
                  COUNT(*) AS recordCount,
                  COALESCE(SUM(LENGTH(CAST(payload AS BLOB))), 0) AS payloadBytes
                FROM client_cache
                GROUP BY environment_id, kind
                ORDER BY environment_id, kind
              `),
      catch: databaseError("inspect-caches"),
    }).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(ClientCacheSummaryRows)),
      Effect.mapError(databaseError("inspect-caches")),
      Effect.map((rows): ReadonlyArray<ClientCacheSummaryRow> =>
        rows.map((row) => ({
          environmentId: row.environmentId as EnvironmentId,
          kind: row.kind,
          recordCount: row.recordCount,
          payloadBytes: row.payloadBytes,
        })),
      ),
    ),
    loadPreferencesJson: (IS_IOS && typeof database.getFirstSync === "function"
      ? Effect.try({
          try: () => database.getFirstSync<StoredPreferencesJson>(readPreferencesSql),
          catch: databaseError("load-preferences"),
        })
      : Effect.tryPromise({
          try: () => database.getFirstAsync<StoredPreferencesJson>(readPreferencesSql),
          catch: databaseError("load-preferences"),
        })
    ).pipe(Effect.map(Option.fromNullishOr)),
    savePreferencesJson: Effect.fn("MobileDatabase.savePreferencesJson")((payload, updatedAt) =>
      Effect.tryPromise({
        try: () =>
          database.runAsync(
            `INSERT INTO client_preferences (singleton, payload, updated_at)
                   VALUES (1, ?, ?)
                   ON CONFLICT (singleton) DO UPDATE SET
                     payload = excluded.payload,
                     updated_at = excluded.updated_at`,
            payload,
            updatedAt,
          ),
        catch: databaseError("save-preferences"),
      }).pipe(Effect.asVoid),
    ),
  });
});

function makeUnavailable(error: MobileDatabaseError): MobileDatabase["Service"] {
  const fail = Effect.fail(error);
  return MobileDatabase.of({
    loadCache: Effect.fn("MobileDatabase.loadCache")(() => fail),
    listCache: Effect.fn("MobileDatabase.listCache")(() => fail),
    saveCache: Effect.fn("MobileDatabase.saveCache")(() => fail),
    removeCache: Effect.fn("MobileDatabase.removeCache")(() => fail),
    clearCacheKind: Effect.fn("MobileDatabase.clearCacheKind")(() => fail),
    clearEnvironmentCache: Effect.fn("MobileDatabase.clearEnvironmentCache")(() => fail),
    clearAllCaches: fail,
    inspectCaches: fail,
    loadPreferencesJson: fail,
    savePreferencesJson: Effect.fn("MobileDatabase.savePreferencesJson")(() => fail),
  });
}

export const make = Effect.result(makeAvailable).pipe(
  Effect.map((result) =>
    result._tag === "Success" ? result.success : makeUnavailable(result.failure),
  ),
);

export const layer = Layer.effect(MobileDatabase, make);
