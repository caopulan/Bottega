import { useAtomValue } from "@effect/atom-react";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentRef,
  type OpenClawSetSession,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, LockKeyholeIcon } from "lucide-react";
import { useState } from "react";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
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
  const enabled =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [localPicker, setLocalPicker] = useState<Picker | null>(null);
  const picker = openPicker === undefined ? localPicker : openPicker;
  const setPicker = onPickerChange ?? setLocalPicker;
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(40);
  const [notice, setNotice] = useState("");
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
  const catalog = useEnvironmentQuery(
    canEdit && picker === "model"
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
  const overridden = gt("Conversation override");
  const model = state?.model || (query.isPending ? gt("Loading…") : gt("Unavailable"));
  const modelName = model.slice(model.lastIndexOf("/") + 1);
  const choices = catalog.data?.models ?? [];
  const filtered = choices.filter((entry) =>
    (entry.name + " " + entry.id).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const usage = state?.usedTokens;
  const window = state?.contextTokens;
  const pct = window && usage != null ? Math.min(100, Math.round((100 * usage) / window)) : null;
  const resetLabel = state?.agentModel
    ? gt("Use agent default") + " · " + state.agentModel
    : gt("Use agent default");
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
  const permissionNotice =
    state && !canEdit && live ? gt("Model selection is read-only for this conversation.") : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <Popover
        open={picker === "model"}
        onOpenChange={(open) => {
          setSearch("");
          setVisible(40);
          setNotice("");
          setPicker(open ? "model" : null);
        }}
      >
        <PopoverTrigger
          render={<Button type="button" size="xs" variant="ghost" />}
          aria-label={[gt("Model"), model, modelOverride ? overridden : null]
            .filter(Boolean)
            .join(" · ")}
        >
          {modelOverride && (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
          )}
          <span className="max-w-36 truncate">{modelName}</span>
          {canEdit ? <ChevronDownIcon /> : state ? <LockKeyholeIcon /> : null}
        </PopoverTrigger>
        <PopoverPopup className="w-72">
          <div className="grid max-h-96 gap-2 overflow-y-auto">
            <div>
              <div className="truncate text-sm font-medium">{model}</div>
              <div className="text-xs text-muted-foreground">
                {modelOverride ? overridden : gt("Agent default")}
              </div>
            </div>
            {canEdit && (
              <>
                <Input
                  aria-label={gt("Search models")}
                  placeholder={gt("Search models")}
                  value={search}
                  maxLength={256}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisible(40);
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!write || !modelOverride}
                  onClick={() => change({ kind: "model", value: null })}
                >
                  {resetLabel}
                </Button>
                {filtered.slice(0, visible).map((entry) => (
                  <Button
                    type="button"
                    key={entry.id}
                    size="sm"
                    variant="ghost"
                    className="justify-start"
                    aria-pressed={entry.id === state?.model}
                    disabled={!write}
                    onClick={() => change({ kind: "model", value: entry.id })}
                  >
                    {entry.id === state?.model && <CheckIcon />}
                    <span className="truncate">{entry.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {entry.id.split("/")[0]}
                    </span>
                  </Button>
                ))}
                {filtered.length > visible && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setVisible(visible + 40)}
                  >
                    {gt("Show more")}
                  </Button>
                )}
                {search.trim() && !choices.some((entry) => entry.id === search.trim()) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!write || catalog.isPending}
                    onClick={() => change({ kind: "model", value: search.trim() })}
                  >
                    {gt("Use {model}", { model: search.trim() })}
                  </Button>
                )}
                {catalog.isPending && <ClawNotice message={gt("Loading…")} />}
              </>
            )}
            {canDefault &&
              state?.canSetDefault &&
              state.model &&
              state.model !== state.agentModel && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!write}
                  onClick={() => change({ kind: "agentModel", value: state.model })}
                >
                  {gt("Set current model as bot default")}
                </Button>
              )}
            <ClawNotice
              message={action.error || query.error || catalog.error || permissionNotice}
            />
          </div>
        </PopoverPopup>
      </Popover>
      {state && (state.levels.length > 0 || state.effortOverridden || picker === "effort") && (
        <Popover
          open={picker === "effort"}
          onOpenChange={(open) => setPicker(open ? "effort" : null)}
        >
          <PopoverTrigger
            render={<Button type="button" size="xs" variant="ghost" />}
            aria-label={[
              gt("Thinking effort"),
              state.effort ?? "",
              state.effortOverridden ? overridden : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            {state.effortOverridden && (
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
            )}
            {state.levels.find((entry) => entry.id === state.effort)?.label ??
              state.effort ??
              gt("Thinking effort")}
            {canEdit ? <ChevronDownIcon /> : <LockKeyholeIcon />}
          </PopoverTrigger>
          <PopoverPopup className="min-w-40">
            <div className="grid gap-1">
              <div className="text-xs text-muted-foreground">
                {state.effortOverridden ? overridden : gt("Agent default")}
              </div>
              {!!state.levels.length || state.effortOverridden ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={!canEdit || !write || !state.effortOverridden}
                    onClick={() => change({ kind: "effort", value: null })}
                  >
                    {gt("Use agent default")}
                  </Button>
                  {state.levels.map((level) => (
                    <Button
                      type="button"
                      key={level.id}
                      size="sm"
                      variant="ghost"
                      aria-pressed={level.id === state.effort}
                      disabled={!canEdit || !write}
                      onClick={() => change({ kind: "effort", value: level.id })}
                    >
                      {level.id === state.effort && <CheckIcon />}
                      {level.label}
                    </Button>
                  ))}
                </>
              ) : (
                <ClawNotice message={gt("Not available")} />
              )}
              <ClawNotice message={action.error || permissionNotice} />
            </div>
          </PopoverPopup>
        </Popover>
      )}
      {state && (
        <Popover
          open={picker === "context"}
          onOpenChange={(open) => {
            setNotice("");
            setPicker(open ? "context" : null);
          }}
        >
          <PopoverTrigger
            render={<Button type="button" size="xs" variant="ghost" />}
            aria-label={[gt("Context usage"), pct === null ? gt("Unknown") : pct + "%"].join(" · ")}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5">
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke="currentColor"
                strokeOpacity=".3"
                strokeWidth="2"
              />
              {pct !== null && (
                <circle
                  cx="8"
                  cy="8"
                  r="6"
                  pathLength="100"
                  strokeDasharray={pct + " 100"}
                  transform="rotate(-90 8 8)"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              )}
            </svg>
            {pct !== null ? pct + "%" : null}
          </PopoverTrigger>
          <PopoverPopup className="w-64">
            <div className="grid gap-2">
              <div>
                {gt("Context usage")} ·{" "}
                {usage != null && window
                  ? gt("{used} of {total} tokens", {
                      used: usage.toLocaleString(),
                      total: window.toLocaleString(),
                    })
                  : gt("Unknown")}
              </div>
              <Button
                type="button"
                size="sm"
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
