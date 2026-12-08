import { useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentRef,
  type OpenClawSetSession,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, CpuIcon, LockKeyholeIcon } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { ComposerControl } from "../../chat/ComposerControl";
import { EffortGlyph } from "../../chat/EffortGlyph";
import { useComposerMenuProps } from "../../chat/composerEventScope";
import { Button } from "../../ui/button";
import { Combobox, ComboboxItem, ComboboxList, ComboboxSearchInput } from "../../ui/combobox";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import { ClawNotice, useClawMutation } from "./shared";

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

const NAMED_EFFORTS = new Set(["adaptive", "auto", "default", "max", "ultra"]);
const OFF_EFFORTS = new Set(["off", "none"]);

function resolveOpenClawEffortBar(
  levels: ReadonlyArray<{ readonly id: string; readonly label: string }>,
  current: string | null | undefined,
) {
  if (!current) return null;
  const ordinary = levels.filter((level) => !NAMED_EFFORTS.has(level.id));
  if (ordinary.length < 2 || ordinary.length > 7) return null;
  const startsAtOff = OFF_EFFORTS.has(ordinary[0]!.id);
  const count = startsAtOff ? ordinary.length - 1 : ordinary.length;
  if (NAMED_EFFORTS.has(current)) {
    const label = levels.find((level) => level.id === current)?.label ?? current;
    return { count, filled: count, special: label, label };
  }
  const index = ordinary.findIndex((level) => level.id === current);
  if (index < 0) return null;
  return {
    count,
    filled: startsAtOff ? index : index + 1,
    special: null,
    label: ordinary[index]!.label,
  };
}

function moveEffortRowFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (!event.currentTarget.contains(event.target as Node)) return;
  const rows = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button[data-effort-row]:not(:disabled)",
    ),
  );
  if (rows.length === 0) return;
  event.preventDefault();
  const current = rows.findIndex((row) => row === document.activeElement);
  const next =
    event.key === "ArrowDown"
      ? rows[(current + 1) % rows.length]
      : rows[(current - 1 + rows.length) % rows.length];
  next?.focus();
}

const PICKER_ROW_CLASS =
  "flex min-h-8 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-not-allowed disabled:opacity-64 sm:min-h-7";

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
  const composerFloatingLayerProps = useComposerMenuProps();
  const effortDisplay = usePrimarySettings((settings) => settings.effortDisplay);
  const isCoarsePointer = useMediaQuery("(pointer: coarse)");
  const enabled =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [localPicker, setLocalPicker] = useState<Picker | null>(null);
  const picker = openPicker === undefined ? localPicker : openPicker;
  const setPicker = onPickerChange ?? setLocalPicker;
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(40);
  const [notice, setNotice] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const effortColumnRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const input = { ...agent, sessionKey };
  const action = useClawMutation(env, serverEnvironment.openClawSetSession);
  const canDefault = useAtomValue(
    serverEnvironment.openClawSetSession.permissionAtom(env, { change: { kind: "agentModel" } }),
  );
  const query = useEnvironmentQuery(
    enabled && openClawAllows(scopes, "read")
      ? serverEnvironment.openClawControls({ environmentId: env, input })
      : null,
  );
  const state = query.data;
  const canEdit =
    enabled &&
    action.allowed &&
    action.online &&
    state?.canSet === true &&
    state.sessionId === sessionId;
  const modelPickerOpen = picker === "model" || picker === "effort";
  const catalog = useEnvironmentQuery(
    canEdit && modelPickerOpen
      ? serverEnvironment.openClawControls({
          environmentId: env,
          input: { ...input, includeModels: true },
        })
      : null,
  );
  if (!enabled) return null;

  const live = !!state && action.online && state.sessionId === sessionId;
  const write = live && action.allowed && !action.busy;
  const modelOverride = Boolean(state?.modelSource);
  const effortOverride = Boolean(state?.effortOverridden);
  const overridden = gt("Conversation override");
  const model = state?.model || (query.isPending ? gt("Loading…") : gt("Unavailable"));
  const modelName = model.slice(model.lastIndexOf("/") + 1);
  const agentDefaultShort = state?.agentModel
    ? state.agentModel.slice(state.agentModel.lastIndexOf("/") + 1)
    : null;
  const choices = catalog.data?.models ?? [];
  const trimmedSearch = search.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();
  const filtered = choices.filter((entry) =>
    `${entry.name} ${entry.id}`.toLowerCase().includes(normalizedSearch),
  );
  const modelChoices = filtered.slice(0, visible);
  const showAgentDefault =
    !trimmedSearch ||
    gt("Use agent default").toLowerCase().includes(normalizedSearch) ||
    (state?.agentModel ?? "").toLowerCase().includes(normalizedSearch);
  const showMoreModels = filtered.length > visible;
  const hasCustomModel =
    trimmedSearch.length > 0 && !choices.some((entry) => entry.id === trimmedSearch);
  const modelOptions = [
    ...(showAgentDefault ? ["agent-default"] : []),
    ...modelChoices.map((entry) => "model:" + entry.id),
    ...(showMoreModels ? ["show-more"] : []),
    ...(hasCustomModel ? ["custom-model"] : []),
  ];

  const hasEffort = Boolean(
    state && (state.levels.length > 0 || state.effortOverridden || picker === "effort"),
  );
  const effortLabel =
    state?.levels.find((entry) => entry.id === state.effort)?.label ?? state?.effort ?? null;
  const effortBar = state ? resolveOpenClawEffortBar(state.levels, state.effort) : null;
  const effortWord = effortBar
    ? (effortBar.special ?? (effortDisplay === "label" ? effortBar.label : null))
    : effortLabel;

  const usage = state?.usedTokens;
  const windowTokens = state?.contextTokens;
  const pct =
    windowTokens && usage != null ? Math.min(100, Math.round((100 * usage) / windowTokens)) : null;
  const contextTone = pct === null ? null : pct >= 90 ? "error" : pct >= 80 ? "warning" : null;

  function change(value: typeof OpenClawSetSession.Type.change) {
    if (!write || !state) return;
    if (value.kind === "agentModel" && (!canDefault || !state.canSetDefault)) return;
    if (value.kind === "compact" && !state.canCompact) return;
    if ((value.kind === "model" || value.kind === "effort") && !canEdit) return;
    setNotice("");
    void action.submit({ ...input, sessionId, change: value }, (result) => {
      if (result?.kind === "compact") {
        setNotice(
          result.compacted
            ? gt("Context compacted")
            : /no .*history|no transcript/i.test(result.reason ?? "")
              ? gt("No messages yet.")
              : result.reason || gt("Context unchanged"),
        );
      } else {
        setPicker(null);
        setSearch("");
      }
      query.refresh();
    });
  }

  function selectModel(option: string | null) {
    if (option === null) return;
    if (option === "agent-default") {
      if (modelOverride) change({ kind: "model", value: null });
      else setPicker(null);
    } else if (option === "show-more") {
      setVisible(visible + 40);
    } else {
      change({
        kind: "model",
        value: option === "custom-model" ? trimmedSearch : option.slice("model:".length),
      });
    }
  }

  const permissionNotice =
    state && !canEdit && live ? gt("Model selection is read-only for this conversation.") : null;
  const showSetDefault = Boolean(
    canDefault && state?.canSetDefault && state.model && state.model !== state.agentModel,
  );
  const footerNotice = action.error || query.error || catalog.error || permissionNotice;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <Popover
        open={modelPickerOpen}
        onOpenChange={(open) => {
          setSearch("");
          setVisible(40);
          setNotice("");
          setPicker(open ? (picker === "effort" ? "effort" : "model") : null);
        }}
      >
        <PopoverTrigger
          render={
            <ComposerControl
              size="sm"
              className="group/model-trigger max-w-64 min-w-0 shrink justify-between"
            />
          }
          aria-label={[
            gt("Model"),
            model,
            effortLabel ? `${gt("Thinking effort")}: ${effortLabel}` : null,
            modelOverride || effortOverride ? overridden : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <CpuIcon
            aria-hidden="true"
            data-composer-control-icon
            className="hidden size-3.5 @max-[340px]/composer-surface:block"
          />
          <span className="flex min-w-0 flex-1 items-center gap-1.5 @max-[340px]/composer-surface:hidden">
            {(modelOverride || effortOverride) && (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
            )}
            <span data-composer-control-label className="min-w-0 truncate">
              {modelName}
            </span>
            {hasEffort && (effortWord || effortBar) ? (
              <span className="-ms-0.5 flex shrink-0 items-center gap-1 text-muted-foreground group-hover/model-trigger:text-foreground group-data-popup-open/model-trigger:text-foreground @max-[460px]/composer-surface:hidden">
                {effortWord ? (
                  <span data-composer-control-label className="max-w-20 truncate text-xs">
                    {effortWord}
                  </span>
                ) : effortBar ? (
                  <EffortGlyph count={effortBar.count} filled={effortBar.filled} size="sm" />
                ) : null}
              </span>
            ) : null}
          </span>
          {canEdit ? (
            <ChevronDownIcon
              data-composer-control-chevron
              className="size-3.5 shrink-0 @max-[340px]/composer-surface:hidden"
            />
          ) : state ? (
            <LockKeyholeIcon
              data-composer-control-icon
              className="size-3.5 shrink-0 @max-[340px]/composer-surface:hidden"
            />
          ) : null}
        </PopoverTrigger>
        <PopoverPopup
          {...composerFloatingLayerProps}
          ref={popupRef}
          initialFocus={
            isCoarsePointer
              ? popupRef
              : picker === "effort" && hasEffort
                ? effortColumnRef
                : canEdit
                  ? searchInputRef
                  : popupRef
          }
          side="top"
          align="start"
          padding="none"
          touchBackdrop
        >
          <div
            className={cn(
              "flex max-h-(--available-height) max-w-full flex-col overflow-hidden",
              hasEffort ? "w-80 sm:w-124" : "w-80",
            )}
          >
            <div className="flex max-h-84 min-h-0 flex-1 overflow-hidden max-sm:max-h-96 max-sm:flex-col">
              <div
                data-model-picker-content
                className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
              >
                {canEdit ? (
                  <Combobox<string>
                    inline
                    open
                    autoHighlight
                    items={modelOptions}
                    filter={null}
                    value={modelOverride ? "model:" + model : "agent-default"}
                    onValueChange={selectModel}
                  >
                    <ComboboxSearchInput
                      ref={searchInputRef}
                      aria-busy={catalog.isPending || undefined}
                      aria-label={gt("Search models")}
                      placeholder={gt("Search models")}
                      value={search}
                      maxLength={256}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setVisible(40);
                      }}
                    />
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                      <ComboboxList className="min-w-0" aria-label={gt("Model")}>
                        {showAgentDefault && (
                          <ComboboxItem
                            value="agent-default"
                            selectedFill={false}
                            disabled={!write}
                            className="min-w-0"
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {gt("Use agent default")}
                            </span>
                            {agentDefaultShort ? (
                              <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">
                                {agentDefaultShort}
                              </span>
                            ) : null}
                            {!modelOverride ? (
                              <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                            ) : null}
                          </ComboboxItem>
                        )}
                        {modelChoices.map((entry) => {
                          const isSelected = modelOverride && entry.id === state?.model;
                          const isAgentDefault =
                            entry.id ===
                            (state?.agentModel ?? (!modelOverride ? state?.model : ""));
                          const providerSlug = entry.id.includes("/")
                            ? entry.id.split("/")[0]
                            : null;
                          return (
                            <ComboboxItem
                              key={entry.id}
                              value={"model:" + entry.id}
                              selectedFill={false}
                              disabled={!write}
                              className="min-w-0"
                            >
                              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                              {providerSlug ? (
                                <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground">
                                  {providerSlug}
                                </span>
                              ) : null}
                              {isSelected ? (
                                <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                              ) : isAgentDefault ? (
                                <span className="shrink-0 text-xs text-muted-foreground/70">
                                  {gt("Default", { $context: "marks the default option" })}
                                </span>
                              ) : null}
                            </ComboboxItem>
                          );
                        })}
                        {showMoreModels && (
                          <ComboboxItem value="show-more" className="min-w-0">
                            {gt("Show more")}
                          </ComboboxItem>
                        )}
                        {hasCustomModel && (
                          <ComboboxItem
                            value="custom-model"
                            disabled={!write || catalog.isPending}
                            className="min-w-0"
                          >
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {gt("Use {model}", { model: trimmedSearch })}
                            </span>
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                      {!catalog.isPending &&
                        filtered.length === 0 &&
                        !trimmedSearch &&
                        choices.length === 0 && (
                          <div className="px-2 py-3 text-xs text-muted-foreground">
                            {gt("Unavailable")}
                          </div>
                        )}
                    </div>
                  </Combobox>
                ) : (
                  <div className="grid gap-1 p-3">
                    <div className="truncate text-sm font-medium">{model}</div>
                    <div className="text-xs text-muted-foreground">
                      {modelOverride ? overridden : gt("Agent default")}
                    </div>
                  </div>
                )}
              </div>

              {hasEffort && state ? (
                <div
                  ref={effortColumnRef}
                  tabIndex={-1}
                  role="radiogroup"
                  aria-label={gt("Thinking effort")}
                  data-model-picker-effort
                  onKeyDown={moveEffortRowFocus}
                  className="flex w-44 shrink-0 flex-col overflow-x-hidden overflow-y-auto border-border/70 border-s p-1.5 outline-none max-sm:w-full max-sm:border-t max-sm:border-s-0"
                >
                  <div className="flex items-center justify-between gap-1 px-2 pt-1 pb-1 text-xs font-medium text-muted-foreground">
                    <span className="truncate">{gt("Thinking effort")}</span>
                  </div>
                  {state.levels.length > 0 || state.effortOverridden ? (
                    <>
                      <button
                        type="button"
                        role="radio"
                        data-effort-row
                        aria-checked={!state.effortOverridden}
                        tabIndex={!state.effortOverridden ? 0 : -1}
                        className={PICKER_ROW_CLASS}
                        disabled={!canEdit || !write}
                        onClick={() => {
                          if (state.effortOverridden) change({ kind: "effort", value: null });
                          else setPicker(null);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{gt("Use agent default")}</span>
                        {!state.effortOverridden ? (
                          <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                        ) : null}
                      </button>
                      {state.levels.map((level) => {
                        const isSelected = state.effortOverridden && level.id === state.effort;
                        const isDefaultLevel = !state.effortOverridden && level.id === state.effort;
                        return (
                          <button
                            type="button"
                            role="radio"
                            data-effort-row
                            key={level.id}
                            aria-checked={isSelected}
                            tabIndex={isSelected ? 0 : -1}
                            className={PICKER_ROW_CLASS}
                            disabled={!canEdit || !write}
                            onClick={() => change({ kind: "effort", value: level.id })}
                          >
                            <span className="min-w-0 flex-1 truncate">{level.label}</span>
                            {isSelected ? (
                              <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                            ) : isDefaultLevel ? (
                              <span className="shrink-0 text-xs text-muted-foreground/70">
                                {gt("Default", { $context: "marks the default option" })}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      {gt("Not available")}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5 border-border/70 border-t bg-muted/30 px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <Tooltip>
                  <TooltipTrigger render={<span className="min-w-0 truncate font-medium" />}>
                    {model}
                  </TooltipTrigger>
                  <TooltipPopup side="top">{model}</TooltipPopup>
                </Tooltip>
                <span className="shrink-0 text-muted-foreground">
                  {modelOverride || effortOverride ? overridden : gt("Agent default")}
                </span>
              </div>
              {showSetDefault && state?.model ? (
                <div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!write}
                    onClick={() => change({ kind: "agentModel", value: state.model })}
                  >
                    {gt("Set current model as bot default")}
                  </Button>
                </div>
              ) : null}
              <ClawNotice message={footerNotice} />
            </div>
          </div>
        </PopoverPopup>
      </Popover>

      {state && (
        <Popover
          open={picker === "context"}
          onOpenChange={(open) => {
            setNotice("");
            setPicker(open ? "context" : null);
          }}
        >
          <PopoverTrigger
            render={<ComposerControl size="xs" />}
            aria-label={[gt("Context usage"), pct === null ? gt("Unknown") : `${pct}%`].join(" · ")}
          >
            <svg
              viewBox="0 0 16 16"
              aria-hidden="true"
              data-composer-control-icon
              className={cn(
                "size-3.5 shrink-0",
                contextTone === "error"
                  ? "text-error"
                  : contextTone === "warning"
                    ? "text-warning"
                    : "text-current",
              )}
            >
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke="currentColor"
                strokeOpacity=".28"
                strokeWidth="2"
              />
              {pct !== null && (
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  pathLength="100"
                  strokeDasharray={`${pct} 100`}
                  transform="rotate(-90 8 8)"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              )}
            </svg>
            {pct !== null ? (
              <span
                data-composer-control-label
                className="tabular-nums @max-[380px]/composer-surface:hidden"
              >
                {pct}%
              </span>
            ) : null}
          </PopoverTrigger>
          <PopoverPopup
            {...composerFloatingLayerProps}
            side="top"
            align="start"
            width="sm"
            padding="compact"
            touchBackdrop
          >
            <div className="grid gap-2.5 py-0.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">{gt("Context usage")}</span>
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    contextTone === "error"
                      ? "text-error-foreground"
                      : contextTone === "warning"
                        ? "text-warning-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  {pct !== null ? `${pct}%` : gt("Unknown")}
                </span>
              </div>
              {pct !== null ? (
                <div className="relative h-1 overflow-hidden rounded-full bg-muted-foreground/25">
                  {pct > 0 ? (
                    <div
                      className={cn(
                        "h-full rounded-full",
                        contextTone === "error"
                          ? "bg-error"
                          : contextTone === "warning"
                            ? "bg-warning"
                            : "bg-foreground/80",
                      )}
                      style={{ width: `max(${pct}%, 6px)` }}
                    />
                  ) : null}
                </div>
              ) : null}
              <div className="text-xs tabular-nums text-muted-foreground">
                {usage != null && windowTokens
                  ? gt("{used} of {total} tokens", {
                      used: usage.toLocaleString(),
                      total: windowTokens.toLocaleString(),
                    })
                  : gt("Unknown")}
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={!state.canCompact || !write}
                onClick={() => change({ kind: "compact" })}
              >
                {gt("Compact context")}
              </Button>
              <ClawNotice
                message={action.error || notice || (state.active ? gt("Running") : null)}
              />
            </div>
          </PopoverPopup>
        </Popover>
      )}
    </div>
  );
}
