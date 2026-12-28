import {
  instructionDraft,
  instructionModes,
  defaultInstructionProvider,
  type InstructionMode,
} from "@renaissancemind/client-runtime/state/agent-instructions";
import { useAtomValue } from "@effect/atom-react";
import { resolveProviderInstanceDisplayName } from "@renaissancemind/client-runtime/state/provider-instance-display";
import {
  AGENT_INSTRUCTIONS_MAX_LENGTH,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Menu } from "../../../components/ui/Menu";
import { serverEnvironment } from "../../../state/server";
import { SettingsRow } from "./SettingsRow";
import { SettingsSection } from "./SettingsSection";

type Props = {
  common: string | null;
  environmentId: EnvironmentId | null;
  rules: ServerSettings["providerAgentInstructions"];
  commonDisabled: boolean;
  providerDisabled: boolean;
  onChange: (patch: ServerSettingsPatch) => void;
};

function Editor(props: {
  value: string | null;
  disabled: boolean;
  instanceId?: ProviderInstanceId;
  mode?: InstructionMode;
  onChange: Props["onChange"];
}) {
  const gt = useGT();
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
    <>
      {mode !== undefined ? (
        <Menu
          title={gt("Instruction mode")}
          actions={instructionModes.map((id) => ({
            id,
            title: labels[id],
            state: id === mode ? "on" : "off",
            attributes: { disabled: props.disabled },
          }))}
          onPressAction={({ nativeEvent }) => {
            const next = instructionModes.find((id) => id === nativeEvent.event);
            if (next) setMode(next);
          }}
        >
          <SettingsRow
            icon="slider.horizontal.3"
            label={gt("Instruction mode")}
            value={labels[mode]}
            disabled={props.disabled}
          />
        </Menu>
      ) : null}
      {showText || changed ? (
        <View className="gap-2 px-4 py-3">
          {showText ? (
            <AppTextInput
              accessibilityLabel={
                mode === undefined ? gt("Shared instructions") : gt("Provider instructions")
              }
              maxLength={AGENT_INSTRUCTIONS_MAX_LENGTH}
              editable={!props.disabled}
              multiline
              textAlignVertical="top"
              className="min-h-24 rounded-xl px-3 py-2 text-base text-foreground"
              value={text}
              placeholder={
                props.value === null
                  ? gt("Mixed. Enter instructions for all selected targets.")
                  : gt("For example, reply in Chinese and run tests after editing code.")
              }
              onChangeText={setText}
            />
          ) : null}
          {changed ? (
            <View className="flex-row flex-wrap justify-end gap-2">
              <Button
                label={gt("Cancel")}
                size="compact"
                onPress={() => {
                  setText(props.value ?? "");
                  setMode(props.mode);
                }}
              />
              <Button
                label={gt("Save")}
                size="compact"
                tone="primary"
                disabled={props.disabled || !canSave}
                onPress={() => props.onChange(patch)}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function ProviderEditor(props: Props & { environmentId: EnvironmentId }) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const providers = config?.providers ?? [];
  const rules = props.rules;
  const [selected, setSelected] = useState(() => defaultInstructionProvider(providers, rules));
  const provider = providers.find((item) => item.instanceId === selected) ?? providers[0];
  if (!provider) return null;
  const id = provider.instanceId;
  const rule = Object.hasOwn(props.rules, id) ? props.rules[id] : undefined;
  return (
    <SettingsSection
      title={gt("Provider instructions")}
      footer={gt("Choose how this provider uses shared instructions across projects.")}
    >
      <Menu
        title={gt("Provider")}
        actions={providers.map((item) => ({
          id: item.instanceId,
          title: resolveProviderInstanceDisplayName(item),
          state: item.instanceId === id ? "on" : "off",
        }))}
        onPressAction={({ nativeEvent }) =>
          setSelected(
            providers.find((item) => item.instanceId === nativeEvent.event)?.instanceId ?? null,
          )
        }
      >
        <SettingsRow
          icon="robot"
          label={gt("Provider")}
          value={resolveProviderInstanceDisplayName(provider)}
        />
      </Menu>
      <Editor
        key={JSON.stringify([id, rule])}
        value={rule?.text ?? ""}
        instanceId={id}
        mode={rule?.mode ?? "inherit"}
        disabled={props.providerDisabled}
        onChange={props.onChange}
      />
    </SettingsSection>
  );
}

export function AgentInstructionsSettings(props: Props) {
  const gt = useGT();
  return (
    <>
      <SettingsSection
        title={gt("Shared instructions")}
        footer={gt("Sent to agents starting with the next turn. Don’t include secrets.")}
      >
        <Editor
          key={JSON.stringify(props.common)}
          value={props.common}
          disabled={props.commonDisabled}
          onChange={props.onChange}
        />
      </SettingsSection>
      {props.environmentId !== null ? (
        <ProviderEditor {...props} environmentId={props.environmentId} />
      ) : (
        <SettingsSection
          title={gt("Provider instructions")}
          footer={gt("Select one environment to edit provider instructions.")}
        >
          <View />
        </SettingsSection>
      )}
    </>
  );
}
