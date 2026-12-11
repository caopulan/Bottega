import {
  ConnectionCatalogDocument,
  type ConnectionCatalogDocument as ConnectionCatalogDocumentType,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
} from "@renaissancemind/client-runtime/platform";
import { ConnectionTransientError } from "@renaissancemind/client-runtime/connection";
import * as Effect from "effect/Effect";
import { msg } from "gt-react-native";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { m } from "../i18n/messages";
import * as MobileSecureStorage from "../persistence/mobile-secure-storage";
import { migrateLegacyConnectionCatalog } from "./migration";

export const CONNECTION_CATALOG_KEY = "bottega.connection-catalog.v1";
export const LEGACY_CONNECTION_CATALOG_KEY = "t3code.connection-catalog.v1";
export const LEGACY_CONNECTIONS_KEY = "bottega.connections";
export const LEGACY_T3CODE_CONNECTIONS_KEY = "t3code.connections";

function isCatalogEmpty(catalog: ConnectionCatalogDocumentType): boolean {
  return (
    catalog.targets.length === 0 &&
    catalog.profiles.length === 0 &&
    catalog.credentials.length === 0 &&
    catalog.remoteDpopTokens.length === 0 &&
    catalog.disabledEnvironmentIds.length === 0 &&
    (catalog.githubRoutingPermissions?.length ?? 0) === 0
  );
}

const CATALOG_ERROR_MESSAGES = {
  decode: msg("Could not decode the local connection catalog: {cause}"),
  encode: msg("Could not encode the local connection catalog: {cause}"),
  load: msg("Could not load the local connection catalog: {cause}"),
  save: msg("Could not save the local connection catalog: {cause}"),
  delete: msg("Could not delete the local connection catalog: {cause}"),
  migrate: msg("Could not migrate the local connection catalog: {cause}"),
};

function catalogError(operation: keyof typeof CATALOG_ERROR_MESSAGES, cause: unknown) {
  return new ConnectionTransientError({
    reason: "remote-unavailable",
    detail: m(CATALOG_ERROR_MESSAGES[operation], { cause: String(cause) }),
  });
}

const ConnectionCatalogDocumentJson = Schema.fromJsonString(ConnectionCatalogDocument);
const decodeConnectionCatalogDocument = Schema.decodeEffect(ConnectionCatalogDocumentJson);
const encodeConnectionCatalogDocument = Schema.encodeEffect(ConnectionCatalogDocumentJson);

const decodeCatalog = Effect.fn("mobile.connectionStorage.decodeCatalog")(function* (raw: string) {
  return yield* decodeConnectionCatalogDocument(raw).pipe(
    Effect.mapError((cause) => catalogError("decode", cause)),
  );
});

const encodeCatalog = Effect.fn("mobile.connectionStorage.encodeCatalog")(function* (
  catalog: ConnectionCatalogDocumentType,
) {
  return yield* encodeConnectionCatalogDocument(catalog).pipe(
    Effect.mapError((cause) => catalogError("encode", cause)),
  );
});

interface CatalogStore {
  readonly read: Effect.Effect<ConnectionCatalogDocumentType, ConnectionTransientError>;
  readonly update: (
    transform: (catalog: ConnectionCatalogDocumentType) => ConnectionCatalogDocumentType,
  ) => Effect.Effect<void, ConnectionTransientError>;
}

export const make = Effect.fn("mobile.connectionStorage.makeCatalogStore")(function* () {
  const storage = yield* MobileSecureStorage.MobileSecureStorage;
  const getItem = (key: string) =>
    storage.getItem(key).pipe(Effect.mapError((cause) => catalogError("load", cause)));
  const setItem = (key: string, value: string) =>
    storage.setItem(key, value).pipe(Effect.mapError((cause) => catalogError("save", cause)));
  const deleteItem = (key: string) =>
    storage.removeItem(key).pipe(Effect.mapError((cause) => catalogError("delete", cause)));
  const state = yield* Ref.make<Option.Option<ConnectionCatalogDocumentType>>(Option.none());
  const lock = yield* Semaphore.make(1);

  const loadLegacyV1Catalog = Effect.fn("mobile.connectionStorage.loadLegacyV1Catalog")(
    function* () {
      const legacyRaw = yield* getItem(LEGACY_CONNECTION_CATALOG_KEY);
      if (legacyRaw === null || legacyRaw.trim() === "") {
        return Option.none<ConnectionCatalogDocumentType>();
      }
      return yield* decodeCatalog(legacyRaw).pipe(
        Effect.flatMap((migrated) =>
          encodeCatalog(migrated).pipe(
            Effect.flatMap((encoded) => setItem(CONNECTION_CATALOG_KEY, encoded)),
            Effect.andThen(deleteItem(LEGACY_CONNECTION_CATALOG_KEY)),
            Effect.as(Option.some(migrated)),
          ),
        ),
        Effect.catch((error) =>
          Effect.logWarning("Discarding corrupt legacy mobile connection catalog", error).pipe(
            Effect.andThen(deleteItem(LEGACY_CONNECTION_CATALOG_KEY)),
            Effect.as(Option.none<ConnectionCatalogDocumentType>()),
          ),
        ),
      );
    },
  );

  const loadLegacyCatalog = Effect.fn("mobile.connectionStorage.loadLegacyCatalog")(function* () {
    const currentLegacyRaw = yield* getItem(LEGACY_CONNECTIONS_KEY);
    const hasCurrentLegacy = currentLegacyRaw !== null && currentLegacyRaw.trim() !== "";
    const legacyKey = hasCurrentLegacy ? LEGACY_CONNECTIONS_KEY : LEGACY_T3CODE_CONNECTIONS_KEY;
    const legacyRaw = hasCurrentLegacy
      ? currentLegacyRaw
      : yield* getItem(LEGACY_T3CODE_CONNECTIONS_KEY);
    const catalog =
      legacyRaw === null || legacyRaw.trim() === ""
        ? EMPTY_CONNECTION_CATALOG_DOCUMENT
        : yield* migrateLegacyConnectionCatalog(legacyRaw).pipe(
            Effect.mapError((cause) => catalogError("migrate", cause)),
            Effect.catch((error) =>
              Effect.logWarning("Discarding corrupt legacy mobile connections", error).pipe(
                Effect.as(EMPTY_CONNECTION_CATALOG_DOCUMENT),
              ),
            ),
          );
    if (legacyRaw !== null && legacyRaw.trim() !== "") {
      const encoded = yield* encodeCatalog(catalog);
      yield* setItem(CONNECTION_CATALOG_KEY, encoded);
      yield* deleteItem(legacyKey);
    }
    return catalog;
  });

  const loadFromLegacySources = Effect.fn("mobile.connectionStorage.loadFromLegacySources")(
    function* () {
      const migratedV1 = yield* loadLegacyV1Catalog();
      if (Option.isSome(migratedV1)) {
        return migratedV1.value;
      }
      return yield* loadLegacyCatalog();
    },
  );

  const loadUnlocked = Effect.fn("mobile.connectionStorage.loadCatalog")(function* () {
    const cached = yield* Ref.get(state);
    if (Option.isSome(cached)) {
      return cached.value;
    }
    const raw = yield* getItem(CONNECTION_CATALOG_KEY);
    let catalog: ConnectionCatalogDocumentType;
    if (raw !== null && raw.trim() !== "") {
      catalog = yield* decodeCatalog(raw).pipe(
        Effect.filterOrElse(
          (decoded) => !isCatalogEmpty(decoded),
          (decoded) => loadLegacyV1Catalog().pipe(Effect.map(Option.getOrElse(() => decoded))),
        ),
        Effect.catch((error) =>
          Effect.logWarning("Discarding corrupt mobile connection catalog", error).pipe(
            Effect.andThen(deleteItem(CONNECTION_CATALOG_KEY)),
            Effect.andThen(loadFromLegacySources()),
          ),
        ),
      );
    } else {
      catalog = yield* loadFromLegacySources();
    }
    yield* Ref.set(state, Option.some(catalog));
    return catalog;
  });

  const read = lock.withPermits(1)(loadUnlocked());
  const update: CatalogStore["update"] = Effect.fn("mobile.connectionStorage.updateCatalog")(
    function* (transform) {
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const next = transform(yield* loadUnlocked());
          const encoded = yield* encodeCatalog(next);
          yield* setItem(CONNECTION_CATALOG_KEY, encoded);
          yield* Ref.set(state, Option.some(next));
        }),
      );
    },
  );

  return { read, update } satisfies CatalogStore;
});
