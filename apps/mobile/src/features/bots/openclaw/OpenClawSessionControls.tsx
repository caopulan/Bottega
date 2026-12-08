import { useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentRef,
  type OpenClawSetSession,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Circle, Svg } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Sheet } from "../../../components/ui/Sheet";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Notice, useOpenClawCommand } from "./controls";

type Picker = "model" | "effort" | "context";
type Props = {
  env: EnvironmentId;
  agent: typeof OpenClawAgentRef.Type;
  sessionKey: string;
  sessionId: string | null;
  scopes: readonly string[];
  openPicker?: Picker | null;
  onPickerChange?: (next: Picker | null) => void;
};
export function OpenClawSessionControls({
  env,
  agent,
  sessionKey,
  sessionId,
  scopes,
  openPicker,
  onPickerChange,
}: Props) {
  const gt = useGT();
  const colors = useResolveClassNames("text-foreground-muted");
  const enabled =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [localPicker, setLocalPicker] = useState<Picker | null>(null);
  const picker = openPicker === undefined ? localPicker : openPicker;
  const setPicker = onPickerChange ?? setLocalPicker;
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(40);
  const [notice, setNotice] = useState("");
  const input = { ...agent, sessionKey };
  const allowed = useAtomValue(serverEnvironment.openClawSetSession.permissionAtom(env));
  const canDefault = useAtomValue(
    serverEnvironment.openClawSetSession.permissionAtom(env, { change: { kind: "agentModel" } }),
  );
  const command = useOpenClawCommand(env, serverEnvironment.openClawSetSession);
  const query = useEnvironmentQuery(
    enabled && openClawAllows(scopes, "read")
      ? serverEnvironment.openClawControls({ environmentId: env, input })
      : null,
  );
  const state = query.data;
  const live = !!state && command.online && state.sessionId === sessionId;
  const canEdit = enabled && live && allowed && state.canSet;
  const catalog = useEnvironmentQuery(
    canEdit && picker === "model"
      ? serverEnvironment.openClawControls({
          environmentId: env,
          input: { ...input, includeModels: true },
        })
      : null,
  );
  if (!enabled) return null;
  const write = live && allowed && !command.busy;
  const model = state?.model || (query.isPending ? gt("Loading…") : gt("Unavailable"));
  const modelName = model.slice(model.lastIndexOf("/") + 1);
  const modelOverride = Boolean(state?.modelSource);
  const overridden = gt("Conversation override");
  const choices = catalog.data?.models ?? [];
  const filtered = choices.filter((x) =>
    (x.name + " " + x.id).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const usage = state?.usedTokens,
    window = state?.contextTokens;
  const pct = window && usage != null ? Math.min(100, Math.round((100 * usage) / window)) : null;
  const effort = state?.levels.find((x) => x.id === state.effort)?.label ?? state?.effort;
  const label = [modelName, state?.levels.length ? effort : null].filter(Boolean).join(" · ");
  const resetLabel = state?.agentModel
    ? gt("Use agent default") + " · " + state.agentModel
    : gt("Use agent default");
  const switchPicker = (next: Picker | null) => {
    setSearch("");
    setVisible(40);
    setNotice("");
    setPicker(next);
  };
  const submit = (change: typeof OpenClawSetSession.Type.change) => {
    if (!state || !write) return;
    if (change.kind === "agentModel" && (!canDefault || !state.canSetDefault)) return;
    if (change.kind === "compact" && !state.canCompact) return;
    if ((change.kind === "model" || change.kind === "effort") && !canEdit) return;
    setNotice("");
    void command.run({ ...input, sessionId, change }, (result) => {
      if (result?.kind === "compact")
        setNotice(
          result.compacted
            ? gt("Context compacted")
            : /no .*history|no transcript/i.test(result.reason ?? "")
              ? gt("No messages yet.")
              : result.reason || gt("Context unchanged"),
        );
      else setPicker(null);
      query.refresh();
    });
  };
  return (
    <View className="max-w-full">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          gt("Conversation settings"),
          label,
          modelOverride || state?.effortOverridden ? overridden : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        onPress={() => switchPicker("model")}
        className="min-h-[44px] max-w-52 flex-row items-center gap-1.5 rounded-full px-2 android:min-h-[48px]"
      >
        {(modelOverride || state?.effortOverridden) && (
          <View className="size-1.5 rounded-full bg-primary" />
        )}
        <AppText numberOfLines={1} className="min-w-0 shrink text-xs">
          {label}
        </AppText>
        {state && (
          <Svg width={14} height={14} viewBox="0 0 16 16" accessible={false}>
            <Circle
              cx={8}
              cy={8}
              r={6}
              stroke={colors.color}
              strokeOpacity={0.35}
              strokeWidth={2}
              fill="none"
            />
            {pct !== null && (
              <Circle
                cx={8}
                cy={8}
                r={6}
                stroke={colors.color}
                strokeWidth={2}
                fill="none"
                rotation={-90}
                origin="8,8"
                strokeDasharray={[(37.7 * pct) / 100, 37.7]}
              />
            )}
          </Svg>
        )}
      </Pressable>
      {picker && (
        <Sheet
          title={gt("Conversation settings")}
          dismissDisabled={command.busy}
          onClose={() => setPicker(null)}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerClassName="gap-3 px-4 pb-6"
          >
            <View className="flex-row flex-wrap items-center gap-1">
              <Button
                size="compact"
                label={gt("Model")}
                tone={picker === "model" ? "primary" : "secondary"}
                onPress={() => switchPicker("model")}
              />
              {(!!state?.levels.length || state?.effortOverridden || picker === "effort") && (
                <Button
                  size="compact"
                  label={gt("Thinking effort")}
                  tone={picker === "effort" ? "primary" : "secondary"}
                  onPress={() => switchPicker("effort")}
                />
              )}
              <Button
                size="compact"
                label={gt("Context usage")}
                tone={picker === "context" ? "primary" : "secondary"}
                onPress={() => switchPicker("context")}
              />
            </View>
            {picker === "model" && (
              <>
                <AppText className="font-t3-semibold">{model}</AppText>
                <AppText className="text-xs text-foreground-muted">
                  {modelOverride ? overridden : gt("Agent default")}
                </AppText>
                {canEdit && (
                  <>
                    <AppTextInput
                      value={search}
                      onChangeText={(value) => {
                        setSearch(value);
                        setVisible(40);
                      }}
                      accessibilityLabel={gt("Search models")}
                      placeholder={gt("Search models")}
                      maxLength={256}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Button
                      size="compact"
                      label={resetLabel}
                      disabled={!write || !modelOverride}
                      onPress={() => submit({ kind: "model", value: null })}
                    />
                    {filtered.slice(0, visible).map((entry) => (
                      <ListActionRow
                        key={entry.id}
                        label={(entry.id === state?.model ? "✓ " : "") + entry.name}
                        description={entry.id}
                        disabled={!write}
                        onPress={() => submit({ kind: "model", value: entry.id })}
                      />
                    ))}
                    {filtered.length > visible && (
                      <Button
                        size="compact"
                        label={gt("Show more")}
                        onPress={() => setVisible(visible + 40)}
                      />
                    )}
                    {search.trim() && !choices.some((entry) => entry.id === search.trim()) ? (
                      <Button
                        size="compact"
                        disabled={!write || catalog.isPending}
                        label={gt("Use {model}", { model: search.trim() })}
                        onPress={() => submit({ kind: "model", value: search.trim() })}
                      />
                    ) : null}
                    {catalog.isPending && <Notice text={gt("Loading…")} />}
                  </>
                )}
                {canDefault &&
                  state?.canSetDefault &&
                  state.model &&
                  state.model !== state.agentModel && (
                    <Button
                      label={gt("Set current model as bot default")}
                      disabled={!write}
                      onPress={() => submit({ kind: "agentModel", value: state.model })}
                    />
                  )}
              </>
            )}
            {picker === "effort" && (
              <>
                <AppText className="font-t3-semibold">{effort ?? gt("Not available")}</AppText>
                <AppText className="text-xs text-foreground-muted">
                  {state?.effortOverridden ? overridden : gt("Agent default")}
                </AppText>
                {state && (state.levels.length > 0 || state.effortOverridden) && (
                  <>
                    <Button
                      size="compact"
                      label={gt("Use agent default")}
                      disabled={!write || !canEdit || !state.effortOverridden}
                      onPress={() => submit({ kind: "effort", value: null })}
                    />
                    <View className="flex-row flex-wrap gap-1">
                      {state.levels.map((entry) => (
                        <Button
                          key={entry.id}
                          size="compact"
                          label={entry.label}
                          tone={state.effort === entry.id ? "primary" : "secondary"}
                          disabled={!write || !canEdit}
                          onPress={() => submit({ kind: "effort", value: entry.id })}
                        />
                      ))}
                    </View>
                  </>
                )}
              </>
            )}
            {picker === "context" && (
              <>
                <AppText>
                  {gt("Context usage")} ·{" "}
                  {usage != null && window
                    ? gt("{used} of {total} tokens", {
                        used: usage.toLocaleString(),
                        total: window.toLocaleString(),
                      })
                    : gt("Unknown")}
                  {pct !== null ? " · " + pct + "%" : ""}
                </AppText>
                <Button
                  label={gt("Compact context")}
                  disabled={!write || !state?.canCompact}
                  onPress={() => submit({ kind: "compact" })}
                />
              </>
            )}
            <Notice
              text={
                command.error ||
                notice ||
                query.error ||
                (picker === "model" && catalog.error) ||
                (!canEdit && live && picker !== "context"
                  ? gt("Model selection is read-only for this conversation.")
                  : null)
              }
            />
          </ScrollView>
        </Sheet>
      )}
    </View>
  );
}
