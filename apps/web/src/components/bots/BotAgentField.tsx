import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ModelSelection, ProjectId, RuntimeMode } from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useProject } from "../../state/entities";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { NO_PROVIDER_MODEL_SELECTION, providerInstanceEntriesFor } from "../../providerInstances";
import { useManagedPolicy } from "../../state/managedPolicy";
import { serverEnvironment } from "../../state/server";
import { ComposerEffortColumn, ComposerPickerFooter } from "../chat/ComposerModelEffort";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import type { TraitsSelectionInput } from "../chat/TraitsPicker";
import { resolveCompatibleRuntimeMode, resolveRuntimeModeOptions } from "../chat/runtimeModeConfig";
import { resolveDefaultModelSettingsPresentation } from "../settings/ProjectDefaultsSettings.logic";
import { Button } from "../ui/button";

export function BotAgentField({
  env,
  projectId,
  value,
  onChange,
  mode,
  onModeChange,
}: {
  env: EnvironmentId;
  projectId: ProjectId | null;
  value: ModelSelection | null;
  onChange: (value: ModelSelection | null) => void;
  mode: RuntimeMode;
  onModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT(),
    m = useMessages();
  const environmentSettings = useEnvironmentSettings(env);
  const project = useProject(projectId ? scopeProjectRef(env, projectId) : null);
  const settings = {
    ...environmentSettings,
    defaultModelSelection: resolveProjectSettings(environmentSettings, projectId, project).settings
      .defaultModelSelection,
  };
  const providers = useAtomValue(serverEnvironment.providersValueAtom(env)) ?? [];
  const policy = useManagedPolicy(env);
  const entries = providerInstanceEntriesFor(providers, settings, projectId);
  const active =
    value ??
    resolveDefaultModelSettingsPresentation({ entries, providers, settings, projectId }, m)
      .selection;
  const shown = active ?? NO_PROVIDER_MODEL_SELECTION;
  const entry = entries.find((e) => e.instanceId === shown.instanceId);
  const traits: TraitsSelectionInput | null =
    entry && active
      ? {
          provider: entry.driverKind,
          instanceId: entry.instanceId,
          models: entry.models,
          model: active.model,
          modelOptions: active.options,
          allowPromptInjectedEffort: false,
          onModelOptionsChange: (options) =>
            onChange(createModelSelection(active.instanceId, active.model, options)),
        }
      : null;
  const supported = providers.find((p) => p.instanceId === shown.instanceId)?.supportedRuntimeModes;
  const compatible = resolveCompatibleRuntimeMode(mode, supported);
  return (
    <div className="min-w-0">
      <div className="mb-1 text-xs font-medium text-muted-foreground">{gt("Agent")}</div>
      <ProviderModelPicker
        environmentId={env}
        activeInstanceId={shown.instanceId}
        model={shown.model}
        activeModelOptions={shown.options}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={getCustomModelOptionsByInstance(
          settings,
          providers,
          shown.instanceId,
          shown.model,
        )}
        isComposerOwned={false}
        triggerClassName="max-w-full"
        triggerAriaLabel={gt("Choose provider and model")}
        {...(!active ? { triggerLabel: gt("Project default") } : {})}
        onInstanceModelChange={(instanceId, model, options) => {
          onChange(pickModelSelection(active, instanceId, model, options));
        }}
        effortColumn={<ComposerEffortColumn traits={traits} />}
        footer={
          <>
            <ComposerPickerFooter
              traits={traits}
              runtimeMode={compatible.mode}
              runtimeModeOptions={resolveRuntimeModeOptions(compatible.modes, policy, m)}
              onRuntimeModeChange={onModeChange}
            />
            {value && (
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                {gt("Use project default")}
              </Button>
            )}
          </>
        }
      />
    </div>
  );
}
