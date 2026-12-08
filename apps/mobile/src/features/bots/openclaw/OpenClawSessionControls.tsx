import { useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentRef,
  type OpenClawSetSession,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Circle, Svg } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { ComposerInlineControl } from "../../../components/ComposerToolbar";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { SegmentedControl } from "../../../components/ui/SegmentedControl";
import { Sheet } from "../../../components/ui/Sheet";
import { cn } from "../../../lib/cn";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { ChoiceRow } from "../../threads/ThreadSettingsRows";
import { Notice, useOpenClawCommand } from "./controls";

type Picker = "model" | "effort" | "context";
type Props = {
  env: EnvironmentId;
  agent: typeof OpenClawAgentRef.Type;
  sessionKey: string;
  sessionId: string | null;
  scopes: readonly string[];
  size?: "regular" | "large";
  openPicker?: Picker | null;
  onPickerChange?: (next: Picker | null) => void;
};

export function OpenClawSessionControls({
  env,
  agent,
  sessionKey,
  sessionId,
  scopes,
  size = "regular",
  openPicker,
  onPickerChange,
}: Props) {
  const gt = useGT();
  const mutedStroke = useResolveClassNames("text-foreground-muted");
  const warningStroke = useResolveClassNames("text-warning-foreground");
  const dangerStroke = useResolveClassNames("text-danger-foreground");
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
  const effortOverride = Boolean(state?.effortOverridden);
  const overridden = gt("Conversation override");
  const choices = catalog.data?.models ?? [];
  const trimmedSearch = search.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();
  const filtered = choices.filter((x) =>
    `${x.name} ${x.id}`.toLowerCase().includes(normalizedSearch),
  );
  const usage = state?.usedTokens;
  const windowTokens = state?.contextTokens;
  const pct =
    windowTokens && usage != null ? Math.min(100, Math.round((100 * usage) / windowTokens)) : null;
  const ringColor =
    pct !== null && pct >= 90
      ? dangerStroke.color
      : pct !== null && pct >= 80
        ? warningStroke.color
        : mutedStroke.color;
  const hasEffort = Boolean(
    state && (state.levels.length > 0 || state.effortOverridden || picker === "effort"),
  );
  const effort = state?.levels.find((x) => x.id === state.effort)?.label ?? state?.effort;
  const accessibilitySummary = [modelName, hasEffort ? effort : null].filter(Boolean).join(" · ");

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

  const tabOptions: Array<{ value: Picker; label: string }> = [
    { value: "model", label: gt("Model") },
    ...(hasEffort ? [{ value: "effort" as const, label: gt("Thinking effort") }] : []),
    { value: "context", label: gt("Context usage") },
  ];

  const visibleCatalog = filtered.slice(0, visible);
  const showDefaultRow =
    !trimmedSearch ||
    gt("Use agent default").toLowerCase().includes(normalizedSearch) ||
    (state?.agentModel ?? "").toLowerCase().includes(normalizedSearch);
  const showCustomModelRow =
    Boolean(trimmedSearch) && !choices.some((entry) => entry.id === trimmedSearch);

  return (
    <View className="shrink">
      <ComposerInlineControl
        size={size}
        emphasized
        maxWidth={210}
        accessibilityLabel={[
          gt("Conversation settings"),
          accessibilitySummary,
          modelOverride || effortOverride ? overridden : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        renderIcon={
          modelOverride || effortOverride
            ? () => <View className="size-2 rounded-full bg-primary" />
            : undefined
        }
        label={modelName}
        suffix={
          hasEffort && effort ? (
            <View className="flex-row items-center gap-1.5">
              <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                {effort}
              </AppText>
              {state ? (
                <Svg width={13} height={13} viewBox="0 0 16 16" accessible={false}>
                  <Circle
                    cx={8}
                    cy={8}
                    r={6}
                    stroke={mutedStroke.color}
                    strokeOpacity={0.35}
                    strokeWidth={2}
                    fill="none"
                  />
                  {pct !== null && (
                    <Circle
                      cx={8}
                      cy={8}
                      r={6}
                      stroke={ringColor}
                      strokeWidth={2}
                      fill="none"
                      rotation={-90}
                      origin="8,8"
                      strokeDasharray={[(37.7 * pct) / 100, 37.7]}
                    />
                  )}
                </Svg>
              ) : null}
            </View>
          ) : state ? (
            <Svg width={13} height={13} viewBox="0 0 16 16" accessible={false}>
              <Circle
                cx={8}
                cy={8}
                r={6}
                stroke={mutedStroke.color}
                strokeOpacity={0.35}
                strokeWidth={2}
                fill="none"
              />
              {pct !== null && (
                <Circle
                  cx={8}
                  cy={8}
                  r={6}
                  stroke={ringColor}
                  strokeWidth={2}
                  fill="none"
                  rotation={-90}
                  origin="8,8"
                  strokeDasharray={[(37.7 * pct) / 100, 37.7]}
                />
              )}
            </Svg>
          ) : undefined
        }
        onPress={() => switchPicker("model")}
      />

      {picker && (
        <Sheet
          title={gt("Conversation settings")}
          dismissDisabled={command.busy}
          onClose={() => setPicker(null)}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerClassName="gap-3 pb-6"
          >
            <View className="px-4">
              <SegmentedControl
                variant="card"
                role="tab"
                options={tabOptions}
                selected={picker}
                onSelect={switchPicker}
              />
            </View>

            {picker === "model" && (
              <>
                <View className="mx-4 gap-0.5 rounded-2xl bg-grouped-card px-4 py-3">
                  <AppText className="font-t3-semibold text-base text-foreground">{model}</AppText>
                  <AppText className="text-xs text-foreground-muted">
                    {modelOverride ? overridden : gt("Agent default")}
                  </AppText>
                </View>

                {canEdit && (
                  <>
                    <View className="px-4">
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
                        className="rounded-xl border border-border-subtle bg-grouped-card px-3.5 py-2.5 text-base text-foreground"
                      />
                    </View>

                    {(showDefaultRow || visibleCatalog.length > 0 || showCustomModelRow) && (
                      <View className="mx-4 overflow-hidden rounded-2xl">
                        {showDefaultRow && (
                          <ChoiceRow
                            label={gt("Use agent default")}
                            description={state?.agentModel ?? undefined}
                            selected={!modelOverride}
                            disabled={!write}
                            isLast={visibleCatalog.length === 0 && !showCustomModelRow}
                            onPress={() => {
                              if (modelOverride) submit({ kind: "model", value: null });
                              else setPicker(null);
                            }}
                          />
                        )}
                        {visibleCatalog.map((entry, index) => (
                          <ChoiceRow
                            key={entry.id}
                            label={entry.name}
                            description={entry.id}
                            selected={modelOverride && entry.id === state?.model}
                            disabled={!write}
                            isLast={index === visibleCatalog.length - 1 && !showCustomModelRow}
                            onPress={() => submit({ kind: "model", value: entry.id })}
                          />
                        ))}
                        {showCustomModelRow && (
                          <ChoiceRow
                            label={gt("Use {model}", { model: trimmedSearch })}
                            selected={false}
                            disabled={!write || catalog.isPending}
                            isLast
                            onPress={() => submit({ kind: "model", value: trimmedSearch })}
                          />
                        )}
                      </View>
                    )}

                    {filtered.length > visible && (
                      <View className="px-4">
                        <Button
                          size="compact"
                          label={gt("Show more")}
                          onPress={() => setVisible(visible + 40)}
                        />
                      </View>
                    )}
                    {catalog.isPending && (
                      <View className="px-4">
                        <Notice text={gt("Loading…")} />
                      </View>
                    )}
                  </>
                )}

                {canDefault &&
                  state?.canSetDefault &&
                  state.model &&
                  state.model !== state.agentModel && (
                    <View className="px-4">
                      <Button
                        label={gt("Set current model as bot default")}
                        disabled={!write}
                        onPress={() => submit({ kind: "agentModel", value: state.model })}
                      />
                    </View>
                  )}
              </>
            )}

            {picker === "effort" && (
              <>
                <View className="mx-4 gap-0.5 rounded-2xl bg-grouped-card px-4 py-3">
                  <AppText className="font-t3-semibold text-base text-foreground">
                    {effort ?? gt("Not available")}
                  </AppText>
                  <AppText className="text-xs text-foreground-muted">
                    {state?.effortOverridden ? overridden : gt("Agent default")}
                  </AppText>
                </View>

                {state && (state.levels.length > 0 || state.effortOverridden) && (
                  <View className="mx-4 overflow-hidden rounded-2xl">
                    <ChoiceRow
                      label={gt("Use agent default")}
                      selected={!state.effortOverridden}
                      disabled={!write || !canEdit}
                      isLast={state.levels.length === 0}
                      onPress={() => {
                        if (state.effortOverridden) submit({ kind: "effort", value: null });
                        else setPicker(null);
                      }}
                    />
                    {state.levels.map((entry, index) => (
                      <ChoiceRow
                        key={entry.id}
                        label={entry.label}
                        selected={Boolean(state.effortOverridden && state.effort === entry.id)}
                        disabled={!write || !canEdit}
                        isLast={index === state.levels.length - 1}
                        onPress={() => submit({ kind: "effort", value: entry.id })}
                      />
                    ))}
                  </View>
                )}
              </>
            )}

            {picker === "context" && (
              <View className="gap-3 px-4">
                <View className="gap-2.5 rounded-2xl bg-grouped-card p-4">
                  <View className="flex-row items-center justify-between gap-2">
                    <AppText className="font-t3-medium text-base text-foreground">
                      {gt("Context usage")}
                    </AppText>
                    <AppText
                      className={cn(
                        "font-t3-semibold text-sm tabular-nums",
                        pct !== null && pct >= 90
                          ? "text-danger-foreground"
                          : pct !== null && pct >= 80
                            ? "text-warning-foreground"
                            : "text-foreground-muted",
                      )}
                    >
                      {pct !== null ? `${pct}%` : gt("Unknown")}
                    </AppText>
                  </View>
                  {pct !== null && (
                    <View className="h-1.5 overflow-hidden rounded-full bg-subtle-strong">
                      {pct > 0 ? (
                        <View
                          className={cn(
                            "h-full rounded-full",
                            pct >= 90 ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-primary",
                          )}
                          style={{ width: `${Math.max(pct, 4)}%` }}
                        />
                      ) : null}
                    </View>
                  )}
                  <AppText className="text-xs tabular-nums text-foreground-muted">
                    {usage != null && windowTokens
                      ? gt("{used} of {total} tokens", {
                          used: usage.toLocaleString(),
                          total: windowTokens.toLocaleString(),
                        })
                      : gt("Unknown")}
                  </AppText>
                </View>
                <Button
                  label={gt("Compact context")}
                  disabled={!write || !state?.canCompact}
                  onPress={() => submit({ kind: "compact" })}
                />
              </View>
            )}

            <View className="px-4">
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
            </View>
          </ScrollView>
        </Sheet>
      )}
    </View>
  );
}
