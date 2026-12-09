import {
  type ProviderInstanceMutation,
  type ServerSettingsPatch,
  ServerSettingsError,
  ExternalSyncRulesSettings,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ServerSettingsService } from "../serverSettings.ts";
import { ProjectService } from "./ProjectService.ts";

export const updateSettingsWithProjectSync = Effect.fn(
  "ProjectService.updateSettingsWithProjectSync",
)(function* (
  settings: ServerSettingsService["Service"],
  projects: ProjectService["Service"],
  patch: ServerSettingsPatch,
  providerMutation?: ProviderInstanceMutation,
) {
  const saved = yield* providerMutation
    ? settings.updateProviderInstance(providerMutation, patch)
    : settings.updateSettings(patch);
  if (patch.externalSyncRulesMutation)
    yield* projects
      .reconcileExternalSyncRules(patch.externalSyncRulesMutation.markersEnabled === true)
      .pipe(
        Effect.mapError(
          (cause) =>
            new ServerSettingsError({
              settingsPath: "externalSyncRules",
              operation: "external-sync-reconcile",
              cause,
            }),
        ),
      );
  return saved;
}, Effect.uninterruptible);

// A restart between the settings-file rename and the SQLite commits, or a settings-file edit,
// must converge without hydrating marker files or synced documents at startup.
export const followExternalSyncRules = Effect.gen(function* () {
  const settings = yield* ServerSettingsService;
  const projects = yield* ProjectService;
  const changes = yield* settings.subscribeChanges;
  const initial = yield* settings.getSettings;
  yield* Stream.concat(Stream.succeed(initial), changes).pipe(
    Stream.map((value) => value.externalSyncRules),
    Stream.changesWith(Schema.toEquivalence(ExternalSyncRulesSettings)),
    Stream.runForEach(() =>
      projects.reconcileExternalSyncRules(false).pipe(Effect.catchCause(Effect.logError)),
    ),
  );
});
