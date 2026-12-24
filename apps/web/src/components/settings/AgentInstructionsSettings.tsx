import {
  instructionDraft,
  instructionModes,
  defaultInstructionProvider,
  type InstructionMode,
} from "@renaissancemind/client-runtime/state/agent-instructions";
import { resolveProviderInstanceDisplayName } from "@renaissancemind/client-runtime/state/provider-instance-display";
import {
  AGENT_INSTRUCTIONS_MAX_LENGTH,
  type ProviderInstanceId,
  type ServerProvider,
  isManagedSettingPath,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettingsMixed, useUpdateScopedSettings } from "./useScopedSettings";

function InstructionsEditor(props: {
  readonly value: string | null;
  readonly instanceId?: ProviderInstanceId;
  readonly mode?: InstructionMode;
}) {
  const gt = useGT();
  const update = useUpdateScopedSettings();
  const [text, setText] = useState(props.value ?? "");
  const [mode, setMode] = useState(props.mode);
  const labels = {
    inherit: gt("Use shared instructions"),
    append: gt("Append to shared instructions"),
    replace: gt("Replace shared instructions"),
    off: gt("Disable instructions"),
  };
  const { changed, showText, canSave, patch } = instructionDraft(props, mode, text);
  return (
    <div className="flex max-w-2xl flex-col gap-2 pt-3 pb-3.5">
      {mode !== undefined ? (
        <div className="flex">
          <Select
            value={mode}
            onValueChange={(next) => {
              if (next) setMode(next);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Instruction mode")}>
              <SelectValue>{labels[mode]}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="start" alignItemWithTrigger={false}>
              {instructionModes.map((option) => (
                <SelectItem key={option} value={option}>
                  {labels[option]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      ) : null}
      {showText ? (
        <Textarea
          rows={4}
          maxLength={AGENT_INSTRUCTIONS_MAX_LENGTH}
          aria-label={mode === undefined ? gt("Shared instructions") : gt("Provider instructions")}
          placeholder={
            props.value === null
              ? gt("Mixed. Enter instructions to apply to all selected targets.")
              : gt("For example, reply in Chinese and run tests after editing code.")
          }
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      ) : null}
      {changed ? (
        <div className="flex items-center justify-end gap-2">
          {showText ? (
            <span className="mr-auto text-xs text-muted-foreground tabular-nums">
              {text.length} / {AGENT_INSTRUCTIONS_MAX_LENGTH}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMode(props.mode);
              setText(props.value ?? "");
            }}
          >
            {gt("Cancel")}
          </Button>
          <Button size="sm" disabled={!canSave} onClick={() => update(patch)}>
            {gt("Save")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ProviderInstructions({ providers }: { providers: readonly ServerProvider[] }) {
  const gt = useGT();
  const { target, connectedEnvironments } = useSettingsScope();
  const policy = connectedEnvironments[0]?.serverConfig?.managedPolicy;
  const rules = target?.settings.providerAgentInstructions ?? {};
  const [selected, setSelected] = useState(() => defaultInstructionProvider(providers, rules));
  const provider = providers.find((item) => item.instanceId === selected) ?? providers[0];
  if (!provider) return null;
  const id = provider.instanceId;
  const rule = Object.hasOwn(rules, id) ? rules[id] : undefined;
  return (
    <SettingsRow
      serverScoped
      settingKeys={["providerAgentInstructions"]}
      title={gt("Provider instructions")}
      description={gt("Choose how this provider uses shared instructions across projects.")}
      control={
        <Select value={id} onValueChange={setSelected}>
          <SelectTrigger size="sm" aria-label={gt("Provider")}>
            <SelectValue>{resolveProviderInstanceDisplayName(provider)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {providers.map((candidate) => (
              <SelectItem key={candidate.instanceId} value={candidate.instanceId}>
                {resolveProviderInstanceDisplayName(candidate)}
                {Object.hasOwn(rules, candidate.instanceId) ? (
                  <span className="ms-2 text-xs text-muted-foreground">{gt("Custom")}</span>
                ) : null}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    >
      <div
        inert={policy !== undefined && isManagedSettingPath(policy, "providerAgentInstructions")}
      >
        <InstructionsEditor
          key={JSON.stringify([id, rule])}
          instanceId={id}
          mode={rule?.mode ?? "inherit"}
          value={rule?.text ?? ""}
        />
      </div>
    </SettingsRow>
  );
}

export function AgentInstructionsSettings({ providers }: { providers: readonly ServerProvider[] }) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { target, targets, connectedEnvironments } = useSettingsScope();
  const managed = connectedEnvironments.find(
    ({ serverConfig }) =>
      serverConfig?.managedPolicy &&
      isManagedSettingPath(serverConfig.managedPolicy, "agentInstructions"),
  )?.serverConfig?.managedPolicy;
  const mixed = useScopedSettingsMixed(["agentInstructions"]);
  const value = mixed ? null : (target?.settings.agentInstructions ?? "");
  const scopeKey = targets.map((item) => [item.environmentId, item.projectId]);
  return (
    <SettingsSection {...setting("agent-instructions")}>
      <SettingsRow
        serverScoped
        settingKeys={["agentInstructions"]}
        title={gt("Shared instructions")}
        description={gt("Sent to agents starting with the next turn. Don’t include secrets.")}
      >
        {managed ? (
          <div className="py-3 text-xs text-muted-foreground">
            {gt("Managed by {organization}.", { organization: managed.organization })}
          </div>
        ) : null}
        <div inert={!!managed}>
          <InstructionsEditor key={JSON.stringify([scopeKey, value])} value={value} />
        </div>
      </SettingsRow>
      {target?.projectId === null && targets.length === 1 ? (
        <ProviderInstructions key={target.environmentId} providers={providers} />
      ) : (
        <SettingsRow
          title={gt("Provider instructions")}
          description={gt("Select one environment to edit provider instructions.")}
        />
      )}
    </SettingsSection>
  );
}
