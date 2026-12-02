import type {
  ContextEntry,
  ContextKind,
  ContextTurn,
  RunId,
  ScopedThreadRef,
  ServerProvider,
} from "@t3tools/contracts";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  submittedContextPrompt,
  contextKindLabels,
  contextSourceLabels,
  contextModeLabels as modes,
  type ContextBrowserMode as Mode,
} from "@t3tools/client-runtime/state/context-details";
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

const colors = {
  system: "bg-guest",
  instructions: "bg-info",
  schemas: "bg-warning",
  user: "bg-primary",
  assistant: "bg-muted-foreground",
  reasoning: "bg-update-foreground",
  call: "bg-update",
  result: "bg-success",
  handoff: "bg-success",
  compaction: "bg-muted-foreground",
  reference: "bg-info",
  attachment: "bg-warning",
} satisfies Record<ContextKind, string>;
import { useRightPanelStore, type ContextTabView } from "../../rightPanelStore";
interface BrowserProps {
  view?: ContextTabView | undefined;
  progress: string;
  threadRef: ScopedThreadRef;
  revision: string;
  providers: readonly ServerProvider[];
}

export function ContextHistoryBrowser(props: BrowserProps) {
  const gt = useGT();
  const {
    compare,
    pages,
    runId: selected,
  } = props.view ?? { compare: false, pages: [], runId: null };
  const select = (view: ContextTabView) =>
    useRightPanelStore.getState().setContextTabView(props.threadRef, view);
  const before = pages.at(-1);
  const query = useEnvironmentQuery(
    orchestrationEnvironment.contextExplorer({
      environmentId: props.threadRef.environmentId,
      input: {
        threadId: props.threadRef.threadId,
        view: "turns",
        revision: props.revision,
        ...(before === undefined ? {} : { before }),
      },
    }),
  );
  const data = query.data?.view === "turns" ? query.data : null;
  const turn = data?.turns.find((r) => r.id === selected) ?? data?.turns[0];
  const previous = data?.turns[data.turns.findIndex((r) => r.id === turn?.id) + 1] ?? data?.earlier;
  function label(r: ContextTurn) {
    const p = props.providers.find((row) => row.instanceId === r.instanceId);
    return gt("Turn {number} · {agent} · {model}", {
      number: r.ordinal,
      agent: p ? resolveProviderInstanceDisplayName(p) : r.instanceId,
      model: r.model,
    });
  }
  if (query.error) return <p role="alert">{query.error}</p>;
  if (!data)
    return (
      <p className="text-xs text-muted-foreground">
        <T>Loading…</T>
      </p>
    );
  return (
    <div className="space-y-4">
      {turn && (
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1">
            <Select
              value={turn.id}
              onValueChange={(value) =>
                select({
                  runId: data.turns.find((r) => r.id === value)?.id ?? null,
                  pages,
                  compare,
                })
              }
            >
              <SelectTrigger size="sm" className="w-full" aria-label={gt("Select turn")}>
                <SelectValue>{label(turn)}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="start">
                {data.turns.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {label(r)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          {(before !== undefined || data.earlier !== null) && (
            <>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Earlier turns")}
                disabled={data.earlier === null}
                onClick={() => {
                  const last = data.turns.at(-1);
                  if (last) {
                    select({ runId: null, pages: [...pages, last.ordinal], compare });
                  }
                }}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Newer turns")}
                disabled={!pages.length}
                onClick={() => {
                  select({ runId: null, pages: pages.slice(0, -1), compare });
                }}
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
      )}
      {turn && previous && (
        <Button
          size="xs"
          variant={compare ? "secondary" : "outline"}
          aria-pressed={compare}
          onClick={() => select({ runId: turn.id, pages, compare: !compare })}
        >
          {gt("Compare previous turn")}
        </Button>
      )}
      {turn ? (
        <div className="@container">
          <div className={compare && previous ? "grid gap-3 @min-[640px]:grid-cols-2" : "min-w-0"}>
            {(compare && previous ? [previous, turn] : [turn]).map((shown) => (
              <section
                key={shown.id}
                aria-label={label(shown)}
                className={
                  compare && previous
                    ? "min-w-0 overflow-hidden rounded-lg border border-border"
                    : "min-w-0"
                }
              >
                {compare && previous && (
                  <h3 className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold">
                    {label(shown)}
                  </h3>
                )}
                <div
                  className={
                    compare && previous
                      ? "max-h-56 overflow-y-auto overscroll-contain p-2 @min-[640px]:max-h-[60dvh]"
                      : ""
                  }
                >
                  <TurnBrowser
                    turn={shown}
                    threadRef={props.threadRef}
                    revision={
                      before === undefined && data.turns[0]?.id === shown.id
                        ? props.progress
                        : shown.id
                    }
                  />
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>No saved content to measure yet.</T>
        </p>
      )}
    </div>
  );
}
interface TurnProps {
  turn: ContextTurn;
  threadRef: ScopedThreadRef;
  revision: string;
}
function TurnBrowser({ turn, threadRef, revision }: TurnProps) {
  const m = useMessages(),
    gt = useGT(),
    locale = useLocale();
  const [step, setStep] = useState<number | undefined>(undefined);
  const [kind, setKind] = useState<ContextKind | undefined>(undefined);
  const [mode, setMode] = useState<Mode>("activity");
  const [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    orchestrationEnvironment.contextExplorer({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        runId: turn.id,
        view: "events",
        revision,
        offset,
        mode,
        ...(kind ? { kind } : {}),
        ...(step === undefined ? {} : { step }),
      },
    }),
  );
  const data = query.data?.view === "events" ? query.data : null;
  if (query.error)
    return (
      <p role="alert" className="text-sm text-destructive-foreground">
        {query.error}
      </p>
    );
  if (!data)
    return (
      <p className="text-xs text-muted-foreground">
        <T>Loading…</T>
      </p>
    );
  const reports = data.reports,
    selectedReport = reports.find((r) => r.step === data.selectedStep);
  const preceding = reports.find((r) => r.step === data.selectedStep - 1);
  const peak = Math.max(1, ...reports.map((r) => r.usedTokens));
  const total = data.composition.reduce((sum, g) => sum + (g.estimatedTokens ?? 0), 0);
  return (
    <div className="space-y-4">
      {reports.length > 0 && (
        <section aria-label={gt("Model requests")} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="shrink-0 text-xs font-medium">
              <T>Model requests</T>
            </h3>
            <div className="w-36 max-w-1/2">
              <Select
                value={String(step ?? "all")}
                onValueChange={(v) => {
                  setStep(v === "all" ? undefined : Number(v));
                  setOffset(0);
                  setKind(undefined);
                }}
              >
                <SelectTrigger size="sm" aria-label={gt("Select request")}>
                  <SelectValue>
                    {step === undefined ? gt("Whole turn") : gt("Request {n}", { n: step })}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="all">{gt("Whole turn")}</SelectItem>
                  {reports.map((r) => (
                    <SelectItem key={r.step} value={String(r.step)}>
                      {gt("Request {n}", { n: r.step })}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          </div>
          <div className="flex items-end gap-1 overflow-x-auto border-b border-border">
            {reports.map((r) => (
              <button
                type="button"
                key={r.step}
                aria-label={gt("Request {n}, {count} tokens", { n: r.step, count: r.usedTokens })}
                aria-pressed={step === r.step}
                onClick={() => {
                  setStep(r.step);
                  setKind(undefined);
                  setOffset(0);
                }}
                className="flex h-16 min-w-5 max-w-12 flex-1 flex-col justify-end rounded-t-sm px-px focus-visible:outline-2"
              >
                <span
                  className="flex w-full flex-col-reverse overflow-hidden rounded-t-sm"
                  style={{ height: Math.max(3, Math.round((r.usedTokens / peak) * 41)) }}
                >
                  <span
                    className={step === r.step ? "bg-primary" : "bg-info/70"}
                    style={{ flex: r.inputTokens ?? r.usedTokens }}
                  />
                  {!!r.outputTokens && (
                    <span className="min-h-px bg-success" style={{ flex: r.outputTokens }} />
                  )}
                </span>
                <span
                  className={`w-full py-0.5 text-center font-mono text-3xs ${step === r.step ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {r.step}
                </span>
              </button>
            ))}
          </div>
          {selectedReport && step !== undefined && (
            <div className="flex flex-wrap gap-x-3 text-xs tabular-nums text-muted-foreground">
              {selectedReport.inputTokens !== null && (
                <span>
                  {gt("{count} input tokens", {
                    count: selectedReport.inputTokens.toLocaleString(locale),
                  })}
                </span>
              )}
              {preceding && (
                <span>
                  {gt("Change {delta}", {
                    delta: new Intl.NumberFormat(locale, { signDisplay: "always" }).format(
                      selectedReport.usedTokens - preceding.usedTokens,
                    ),
                  })}
                </span>
              )}
              {selectedReport.outputTokens !== null && (
                <span>
                  {gt("{count} output tokens", {
                    count: selectedReport.outputTokens.toLocaleString(locale),
                  })}
                </span>
              )}
            </div>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-1">
        {(Object.keys(modes) as Mode[]).map((v) => (
          <Button
            key={v}
            size="xs"
            variant={mode === v ? "secondary" : "ghost"}
            aria-pressed={mode === v}
            onClick={() => {
              setMode(v);
              setKind(undefined);
              setOffset(0);
              if (v === "input" && reports.length > 0 && step === undefined)
                setStep(reports.at(-1)?.step);
            }}
          >
            {m(modes[v])}
          </Button>
        ))}
      </div>
      {data.composition.length > 0 && (
        <section aria-label={gt("Content composition")} className="space-y-2">
          {total > 0 && (
            <div aria-hidden className="flex h-2 gap-px overflow-hidden rounded-full bg-muted">
              {data.composition
                .filter((g) => g.estimatedTokens)
                .map((g) => (
                  <span
                    key={g.kind}
                    className={colors[g.kind]}
                    style={{ flex: g.estimatedTokens ?? 0 }}
                  />
                ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            {data.composition.map((g) => (
              <Button
                key={g.kind}
                size="xs"
                variant={kind === g.kind ? "secondary" : "ghost"}
                aria-pressed={kind === g.kind}
                onClick={() => {
                  setKind(kind === g.kind ? undefined : g.kind);
                  setOffset(0);
                }}
              >
                <span className={`size-2 rounded-full ${colors[g.kind]}`} />
                {m(contextKindLabels[g.kind])}
                <span className="text-muted-foreground tabular-nums">
                  {g.estimatedTokens === null
                    ? gt("Unmeasured")
                    : "≈" + g.estimatedTokens.toLocaleString(locale)}
                </span>
              </Button>
            ))}
          </div>
        </section>
      )}
      {data.hasSubmittedPrompt && (
        <Entry
          row={{ ...submittedContextPrompt, title: gt("Submitted user request") }}
          threadRef={threadRef}
          runId={turn.id}
          revision={revision}
        />
      )}
      {data.partial && (
        <p className="text-xs text-muted-foreground">
          <T>Part of the native history is unavailable.</T>
        </p>
      )}
      {data.basis === "native" && (
        <p className="text-xs text-muted-foreground">
          <T>Native history. Token estimates use saved text before provider truncation.</T>
        </p>
      )}
      {data.basis === "saved" && (
        <p className="text-xs text-muted-foreground">
          <T>Showing recorded turn activity. The provider’s full request is unavailable.</T>
        </p>
      )}
      <div className="divide-y divide-border border-y border-border">
        {data.entries.map((row) => (
          <Entry
            key={row.key}
            row={row}
            threadRef={threadRef}
            runId={turn.id}
            revision={revision}
          />
        ))}
      </div>
      {!data.entries.length && (
        <p className="text-sm text-muted-foreground">
          <T>No matching entries.</T>
        </p>
      )}
      {(offset > 0 || data.nextOffset !== null) && (
        <div className="flex justify-between">
          <Button
            size="xs"
            variant="outline"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - 50))}
          >
            <T>Previous</T>
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={data.nextOffset === null}
            onClick={() => setOffset(data.nextOffset ?? offset)}
          >
            <T>Next</T>
          </Button>
        </div>
      )}
    </div>
  );
}
function Entry({
  row,
  threadRef,
  runId,
  revision,
}: {
  row: ContextEntry;
  threadRef: ScopedThreadRef;
  runId: RunId;
  revision: string;
}) {
  const m = useMessages(),
    gt = useGT();
  const [open, setOpen] = useState(false),
    [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    open && row.expandable
      ? orchestrationEnvironment.contextExplorer({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            runId,
            view: "body",
            key: row.key,
            offset,
            revision,
          },
        })
      : null,
  );
  const body = query.data?.view === "body" ? query.data : null;
  return (
    <article className="py-2">
      <button
        type="button"
        aria-expanded={open}
        disabled={!row.expandable}
        className="block w-full text-start focus-visible:outline-2"
        onClick={() => {
          setOpen(!open);
          setOffset(0);
        }}
      >
        <span className="flex items-center gap-2 text-xs">
          <span className={`size-2 shrink-0 rounded-full ${colors[row.kind]}`} />
          <strong className="font-medium">{m(contextKindLabels[row.kind])}</strong>
          <span className="truncate text-muted-foreground">{row.title}</span>
          <span className="ms-auto shrink-0 text-muted-foreground">
            {m(contextSourceLabels[row.source])}
          </span>
          {row.estimatedTokens !== null && (
            <span className="shrink-0 font-mono text-3xs text-muted-foreground">
              ≈{row.estimatedTokens.toLocaleString()}
            </span>
          )}
          {row.expandable && (
            <ChevronDown className={`size-3 shrink-0 ${open ? "rotate-180" : ""}`} />
          )}
        </span>
        {!open && row.preview && (
          <span className="mt-1 block truncate font-mono text-xs text-muted-foreground">
            {row.preview}
          </span>
        )}
      </button>
      {open &&
        (query.error ? (
          <p role="alert">{query.error}</p>
        ) : body ? (
          <>
            <pre className="my-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted/50 p-2 font-mono text-xs select-text">
              {body.text}
            </pre>
            {(offset > 0 || body.nextOffset !== null) && (
              <div className="flex gap-1">
                <Button size="xs" variant="outline" onClick={() => setOffset(0)} disabled={!offset}>
                  {gt("Start")}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setOffset(body.nextOffset ?? offset)}
                  disabled={body.nextOffset === null}
                >
                  {gt("Continue reading")}
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            <T>Loading…</T>
          </p>
        ))}
    </article>
  );
}
