import {
  instructionDraft,
  instructionModes,
  defaultInstructionProvider,
  type InstructionMode,
} from "@renaissancemind/client-runtime/state/agent-instructions";
import { resolveProviderInstanceDisplayName } from "@renaissancemind/client-runtime/state/provider-instance-display";
import {
  AGENT_INSTRUCTIONS_MAX_LENGTH,
  type ServerProvider,
  isManagedSettingPath,
} from "@renaissancemind/contracts";
import { CircleOffIcon, LayersIcon, PlusIcon, ReplaceIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useState } from "react";

import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ScrollArea } from "../ui/scroll-area";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettingsMixed, useUpdateScopedSettings } from "./useScopedSettings";

function useInstructionLabels() {
  const gt = useGT();
  return {
    inherit: gt("Inherit", { $context: "agent instruction mode" }),
    append: gt("Append", { $context: "agent instruction mode" }),
    replace: gt("Replace", { $context: "agent instruction mode" }),
    off: gt("Off", { $context: "agent instruction mode" }),
  };
}

const modeIcons = {
  inherit: LayersIcon,
  append: PlusIcon,
  replace: ReplaceIcon,
  off: CircleOffIcon,
};

function ProviderLabel({ provider }: { provider: ServerProvider }) {
  const name = resolveProviderInstanceDisplayName(provider);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ProviderInstanceIcon
        driverKind={provider.driver}
        displayName={name}
        accentColor={provider.accentColor}
        showBadge={!!provider.accentColor}
        className="size-5"
        iconClassName="size-4"
      />
      <span className="truncate">{name}</span>
    </span>
  );
}

function InstructionsEditor(props: {
  readonly value: string | null;
  readonly mode?: InstructionMode;
  readonly provider?: ServerProvider;
  readonly shared?: string;
}) {
  const gt = useGT();
  const update = useUpdateScopedSettings();
  const [text, setText] = useState(props.value ?? "");
  const [mode, setMode] = useState(props.mode);
  const labels = useInstructionLabels();
  const descriptions = {
    inherit: gt("Use shared instructions"),
    append: gt("These instructions follow the shared instructions."),
    replace: gt("Only these instructions are sent to this provider."),
    off: gt("This provider receives neither shared nor custom instructions."),
  };
  const { changed, showText, canSave, patch } = instructionDraft(
    props.provider ? { ...props, instanceId: props.provider.instanceId } : props,
    mode,
    text,
  );
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {mode !== undefined && props.provider ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="hidden min-w-0 text-sm font-medium @min-[39rem]/settings-row:block">
              <ProviderLabel provider={props.provider} />
            </div>
            <div className="hidden max-w-full @min-[39rem]/settings-row:block">
              <ToggleGroup
                aria-label={gt("Instruction mode")}
                value={[mode]}
                onValueChange={(next) => {
                  const option = instructionModes.find((item) => item === next[0]);
                  if (option) setMode(option);
                }}
              >
                {instructionModes.map((option) => {
                  const Icon = modeIcons[option];
                  return (
                    <Toggle key={option} value={option}>
                      <Icon
                        aria-hidden
                        className="hidden size-3.5 @min-[45rem]/settings-row:block"
                      />
                      {labels[option]}
                    </Toggle>
                  );
                })}
              </ToggleGroup>
            </div>
            <div className="grid w-full min-w-0 @min-[39rem]/settings-row:hidden">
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
          </div>
          {mode === "off" || (mode === "inherit" && !props.shared) ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-muted/30 px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground @min-[39rem]/settings-row:min-h-36">
              {mode === "off" ? (
                <CircleOffIcon aria-hidden className="size-5" />
              ) : (
                <LayersIcon aria-hidden className="size-5" />
              )}
              {descriptions[mode]}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">{descriptions[mode]}</p>
          )}
          {mode === "inherit" && props.shared ? (
            <div className="max-h-36 overflow-y-auto rounded-lg bg-muted/40 px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground wrap-anywhere">
              {props.shared}
            </div>
          ) : null}
        </>
      ) : null}
      {showText ? (
        <Textarea
          rows={mode === undefined ? 4 : 5}
          maxLength={AGENT_INSTRUCTIONS_MAX_LENGTH}
          aria-label={mode === undefined ? gt("Shared instructions") : gt("Provider instructions")}
          placeholder={
            props.value === null
              ? gt("Mixed. Enter instructions to apply to all selected targets.")
              : mode !== undefined
                ? gt("Enter instructions for this provider…")
                : gt("For example, reply in Chinese and run tests after editing code.")
          }
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      ) : null}
      {changed || showText ? (
        <div className="flex min-h-7 items-center justify-end gap-2">
          {showText ? (
            <span className="mr-auto text-xs text-muted-foreground tabular-nums">
              {text.length} / {AGENT_INSTRUCTIONS_MAX_LENGTH}
            </span>
          ) : null}
          {changed ? (
            <>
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
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ProviderInstructions({ providers }: { providers: readonly ServerProvider[] }) {
  const gt = useGT();
  const { target, connectedEnvironments } = useSettingsScope();
  const policy = connectedEnvironments[0]?.serverConfig?.managedPolicy;
  const labels = useInstructionLabels();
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
    >
      <div className="mt-3 grid min-w-0 gap-3 pb-3 @min-[39rem]/settings-row:grid-cols-[12rem_minmax(0,1fr)] @min-[39rem]/settings-row:gap-5">
        <div className="hidden min-w-0 border-r border-border/60 pr-3 @min-[39rem]/settings-row:block">
          <ScrollArea className="max-h-60" radius="none" chainVerticalScroll scrollFade>
            <div
              className="grid grid-cols-[minmax(0,1fr)] gap-1"
              role="group"
              aria-label={gt("Provider")}
            >
              {providers.map((candidate) => {
                const saved = Object.hasOwn(rules, candidate.instanceId)
                  ? rules[candidate.instanceId]
                  : undefined;
                return (
                  <button
                    type="button"
                    key={candidate.instanceId}
                    aria-pressed={id === candidate.instanceId}
                    onClick={() => setSelected(candidate.instanceId)}
                    className="flex h-9 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none aria-pressed:bg-foreground/[0.07] aria-pressed:font-medium"
                  >
                    <ProviderLabel provider={candidate} />
                    {saved ? (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {labels[saved.mode]}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </div>
        <div className="grid min-w-0 @min-[39rem]/settings-row:hidden">
          <Select value={id} onValueChange={setSelected}>
            <SelectTrigger size="sm" aria-label={gt("Provider")}>
              <SelectValue>
                <ProviderLabel provider={provider} />
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="start" alignItemWithTrigger={false}>
              {providers.map((candidate) => (
                <SelectItem key={candidate.instanceId} value={candidate.instanceId}>
                  <ProviderLabel provider={candidate} />
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="min-w-0" inert={isManagedSettingPath(policy, "providerAgentInstructions")}>
          <InstructionsEditor
            key={JSON.stringify([id, rule])}
            provider={provider}
            shared={target?.settings.agentInstructions ?? ""}
            mode={rule?.mode ?? "inherit"}
            value={rule?.text ?? ""}
          />
        </div>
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
        <div className="pt-3 pb-2" inert={!!managed}>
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
