import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

import * as ElectronProtocol from "../electron/ElectronProtocol.ts";
import { readChromiumLocalStorage } from "./chromiumLocalStorage.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import { LEGACY_DESKTOP_PROFILE_NAME } from "./DesktopStatePaths.ts";

/** Reads another local profile without opening it in Chromium, even while the original app runs. */
export class DesktopLegacyLocalStorage extends Context.Service<
  DesktopLegacyLocalStorage,
  {
    readonly load: (userDataPath: string) => Effect.Effect<void>;
    readonly take: Effect.Effect<Option.Option<Readonly<Record<string, string>>>>;
    readonly complete: Effect.Effect<void>;
  }
>()("@renaissancemind/desktop/app/DesktopLegacyLocalStorage") {}

const MARKER_FILE_NAME = "v1-local-storage-imported";
const ORIGINAL_DISPLAY_MARKER = "original-t3-display-imported-v1";
const BOTTEGA_MIGRATION_MARKER = "bottega-local-storage-migrated-v1";
const BOTTEGA_ORIGIN_RECOVERY_MARKER = "bottega-origin-recovered-v1";
const DISPLAY_KEYS = new Set([
  "t3code:theme",
  "t3code:theme-appearance-mode",
  "t3code:theme-follow-system",
  "t3code:theme-halves:v1",
  "t3code:themes:v1",
  "t3code:ui-state:v1",
  "t3code:right-panel-state:v2",
  "t3code:diff-panel-state:v1",
  "t3code:sidebar:settled-expanded",
  "t3code:sidebar:snoozed-expanded",
  "t3code:sidebar:working-expanded",
]);
const V1_PROFILE_NAMES = ["T3 Code (Alpha)", "t3code"];

const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const items = yield* Ref.make(Option.none<Readonly<Record<string, string>>>());
  const markerPath = yield* Ref.make(Option.none<string>());

  /** Newest file mtime in a directory; appending to a log leaves the directory's own mtime alone. */
  const newestFileMtime = Effect.fn("DesktopLegacyLocalStorage.newestFileMtime")(
    function* (directory: string) {
      let newest = 0;
      for (const name of yield* fs.readDirectory(directory)) {
        const info = yield* fs.stat(path.join(directory, name)).pipe(Effect.option);
        if (Option.isNone(info)) continue;
        const mtime = Option.match(info.value.mtime, {
          onNone: () => 0,
          onSome: (date) => date.getTime(),
        });
        newest = Math.max(newest, mtime);
      }
      return newest;
    },
    (effect, _directory) => effect.pipe(Effect.option),
  );

  const findV1LocalStorage = Effect.gen(function* () {
    let newest: { readonly directory: string; readonly mtime: number } | null = null;
    for (const name of V1_PROFILE_NAMES) {
      const directory = path.join(environment.appDataDirectory, name, "Local Storage", "leveldb");
      const mtime = yield* newestFileMtime(directory);
      if (Option.isNone(mtime)) continue;
      if (newest === null || mtime.value > newest.mtime) newest = { directory, mtime: mtime.value };
    }
    return newest?.directory ?? null;
  });

  const writeMarker = Effect.gen(function* () {
    const marker = yield* Ref.get(markerPath);
    if (Option.isNone(marker)) return;
    yield* fs
      .writeFileString(marker.value, "")
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning("Could not record the renderer storage import", error),
        ),
      );
  });

  const has = (resource: string) => fs.exists(resource).pipe(Effect.orElseSucceed(() => false));

  const queueImport = Effect.fn("desktop.legacyLocalStorage.queueImport")(function* (input: {
    readonly marker: string;
    readonly directory: string | null;
    readonly source: DesktopEnvironment.DesktopStorageName;
    readonly displayOnly?: boolean;
  }) {
    if (yield* has(input.marker)) return;
    yield* Ref.set(markerPath, Option.some(input.marker));
    if (input.directory === null) return yield* writeMarker;
    const origin = ElectronProtocol.getDesktopOrigin(false, input.source);
    const read = yield* readChromiumLocalStorage(input.directory, origin).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.tapError((error) =>
        Effect.logWarning("Could not read renderer storage; will retry next launch", error),
      ),
      Effect.option,
    );
    if (Option.isNone(read)) return;
    const imported = input.displayOnly
      ? [...read.value].filter(
          ([key]) => DISPLAY_KEYS.has(key) || key.startsWith("t3code:preview-panel-width:"),
        )
      : read.value;
    const values = Object.fromEntries(imported);
    yield* Effect.logInfo("Renderer storage ready to import", {
      directory: input.directory,
      origin,
      keys: Object.keys(values).length,
    });
    yield* Ref.set(items, Option.some(values));
  });

  const load = Effect.fn("desktop.legacyLocalStorage.load")(function* (userDataPath: string) {
    if (environment.isDevelopment) return;
    const bottegaMigration = path.join(userDataPath, BOTTEGA_MIGRATION_MARKER);
    const brandedIndexedDb = path.join(
      userDataPath,
      "IndexedDB",
      "bottega_app_0.indexeddb.leveldb",
      "CURRENT",
    );
    if (
      environment.storageName === "t3code" &&
      ((yield* has(bottegaMigration)) || (yield* has(brandedIndexedDb)))
    ) {
      yield* queueImport({
        marker: path.join(userDataPath, BOTTEGA_ORIGIN_RECOVERY_MARKER),
        directory: path.join(userDataPath, "Local Storage", "leveldb"),
        source: "bottega",
      });
      return;
    }
    const chunqiuDirectory = path.join(
      environment.appDataDirectory,
      LEGACY_DESKTOP_PROFILE_NAME,
      "Local Storage",
      "leveldb",
    );
    if (environment.storageName === "bottega" && (yield* has(chunqiuDirectory))) {
      yield* queueImport({
        marker: bottegaMigration,
        directory: chunqiuDirectory,
        source: "t3code",
      });
      return;
    }

    const originalDirectory = path.join(
      environment.appDataDirectory,
      "t3code-v2",
      "Local Storage",
      "leveldb",
    );
    const importingOriginal = yield* has(originalDirectory);
    const marker = path.join(
      userDataPath,
      importingOriginal ? ORIGINAL_DISPLAY_MARKER : MARKER_FILE_NAME,
    );
    if (yield* has(marker)) return;
    yield* queueImport({
      marker,
      directory: importingOriginal ? originalDirectory : yield* findV1LocalStorage,
      source: "t3code",
      displayOnly: importingOriginal,
    });
  });

  return DesktopLegacyLocalStorage.of({
    load,
    take: Ref.getAndSet(items, Option.none()),
    complete: writeMarker,
  });
});

export const layer = Layer.effect(DesktopLegacyLocalStorage, make);
