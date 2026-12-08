import styles from "./context.module.css";
import { useDeferredValue, useState } from "react";
import { ChevronRight } from "lucide-react";
import { T, useGT, useLocale, useMessages } from "gt-react";
import type {
  ContextEntry,
  ContextExplorerInput,
  ContextExplorerResult,
  ContextKind,
  ContextTurn,
  RunId,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import {
  contextKindLabels,
  contextSourceLabels,
  submittedContextPrompt,
} from "@renaissancemind/client-runtime/state/context-details";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { useEnvironmentQuery } from "../../../state/query";
import ChatMarkdown from "../../ChatMarkdown";
import {
  categories,
  categoryOf,
  categoryKinds,
  color,
  viewsFor,
  type Category,
} from "./presentation";
import { fmt, ToolCallCard, ToolSchema } from "./upstream/charts.js";
type Events = Extract<ContextExplorerResult, { view: "events" }>;
type EventSelection = Omit<
  Extract<ContextExplorerInput, { view: "events" }>,
  "threadId" | "revision" | "runId"
>;
export function contextQuery(
  ref: ScopedThreadRef,
  runId: RunId,
  revision: string,
  selection: EventSelection | { view: "body"; key: string; offset: number },
) {
  return orchestrationEnvironment.contextExplorer({
    environmentId: ref.environmentId,
    input: { ...selection, threadId: ref.threadId, runId, revision },
  });
}
export interface BrowserFocus {
  category: Category;
  row?: ContextEntry;
  key?: string;
}
interface Source {
  threadRef: ScopedThreadRef;
  turn: ContextTurn;
  revision: string;
}
interface Props extends Source {
  step?: number | undefined;
  delta: false | "step" | "turn";
  detail: Events | null;
  focus: BrowserFocus | null;
  turns: readonly ContextTurn[];
  following?: boolean;
  followLatest?: () => void;
  selectedStep?: (id: RunId, step: number | null) => void;
}
export function ContextBrowserCard(props: Props) {
  const gt = useGT(),
    locale = useLocale();
  const { t, Bar } = viewsFor(locale);
  const [opened, setOpened] = useState<Category | null>(null),
    [override, setOverride] = useState<BrowserFocus | null>(null);
  const focus = props.focus !== override ? props.focus : null;
  const category = focus?.category ?? opened;
  const [kind, setKind] = useState<ContextKind | undefined>(undefined);
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState<"recent" | "size" | "name">("recent");
  const [offset, setOffset] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const key = focus?.row?.key ?? focus?.key ?? selectedKey;
  const queryText = useDeferredValue(search.trim().slice(0, 256));
  const mode = props.step === undefined ? "activity" : "input";
  const query = useEnvironmentQuery(
    category || !props.detail
      ? contextQuery(props.threadRef, props.turn.id, props.revision, {
          view: "events",
          mode,
          ...(props.step ? { step: props.step } : {}),
          ...(category
            ? {
                kinds: category === "skill" ? ["instructions"] : categoryKinds[category],
                skill: category === "skill",
              }
            : {}),
          ...(kind ? { kind } : {}),
          ...(queryText ? { search: queryText } : {}),
          ...(props.delta && props.step ? { added: props.delta } : {}),
          sort,
          offset,
        })
      : null,
  );
  const page = query.data?.view === "events" ? query.data : null;
  const data = props.detail ?? page;
  const parts = categories.map((cat) => {
    const groups = data?.composition.filter((g) => categoryOf(g.kind, g.skill) === cat) ?? [];
    return {
      key: cat,
      color: color(cat),
      value: groups.reduce((n, g) => n + (g.estimatedTokens ?? 0), 0),
      count: groups.reduce((n, g) => n + g.count, 0),
    };
  });
  const total = parts.reduce((n, p) => n + p.value, 0);
  const optionValue = (id: RunId, s: number | null) => id + "/" + (s ?? "turn");
  function selectCat(cat: Category | null) {
    setOpened(cat);
    setOverride(props.focus);
    setSearch("");
    setOffset(0);
    setKind(undefined);
    setSelectedKey(null);
  }
  const rows =
    page?.entries.filter((e) => !category || categoryOf(e.kind, e.skill) === category) ?? [];
  const linked = focus?.row;
  const selection = props.following ? "latest" : optionValue(props.turn.id, props.step ?? null);
  return (
    <section
      className={[styles["ctx-card"], styles["ctx-browser"]].join(" ")}
      aria-label={t("browser.title")}
    >
      <header className={styles["ctx-card-head"]}>
        <h3>{t("browser.title")}</h3>
        {props.selectedStep && (
          <select
            aria-label={gt("Select turn")}
            value={selection}
            onChange={(e) => {
              if (e.target.value === "latest") {
                props.followLatest?.();
                return;
              }
              const opt = e.currentTarget.selectedOptions[0];
              const turn = props.turns.find((r) => r.id === opt?.dataset.run);
              if (turn) props.selectedStep?.(turn.id, Number(opt?.dataset.step) || null);
            }}
          >
            {props.followLatest && <option value="latest">{gt("Latest recorded request")}</option>}
            {props.turns.map((turn) => (
              <optgroup
                key={turn.id}
                label={gt("Turn {number} · {agent} · {model}", {
                  number: turn.ordinal,
                  agent: turn.instanceId,
                  model: turn.model,
                })}
              >
                {(turn.timeline?.points.length ? turn.timeline.points : [{ step: null }]).map(
                  (p) => (
                    <option
                      key={p.step ?? 0}
                      data-run={turn.id}
                      data-step={p.step ?? 0}
                      value={optionValue(turn.id, p.step)}
                    >
                      {p.step
                        ? t("browser.pickStep", { t: turn.ordinal, s: p.step })
                        : t("tip.turn1", { t: turn.ordinal })}{" "}
                      · {turn.model}
                    </option>
                  ),
                )}
              </optgroup>
            ))}
          </select>
        )}
      </header>
      <div className={styles["ctx-subhead"]}>
        <b>
          {props.step
            ? t("browser.stepAt", { t: props.turn.ordinal, s: props.step })
            : t("tip.turn1", { t: props.turn.ordinal })}
        </b>
        <span>{props.turn.model}</span>
        <span>{t("detail.estTotal", { n: fmt(total) })}</span>
      </div>
      <Bar parts={parts} height={8} tip={false} />
      {query.error && <p role="alert">{query.error}</p>}
      {!data && (
        <p>
          <T>Loading…</T>
        </p>
      )}
      {parts.map((part) => {
        const cat = part.key,
          open = category === cat;
        return (
          <div className={styles["ctx-category"]} key={cat}>
            <button
              type="button"
              className={styles["ctx-cat-head"]}
              aria-expanded={open}
              disabled={!part.count && !open}
              onClick={() => selectCat(open ? null : cat)}
            >
              <ChevronRight className={open ? styles["ctx-open"] : undefined} />
              <i style={{ background: part.color }} />
              <b>{t("cat." + cat)}</b>
              <small>{t("browser.items", { n: part.count })}</small>
              <span>≈{fmt(part.value)}</span>
              <small>{total ? Math.round((part.value / total) * 100) : 0}%</small>
            </button>
            {open && (
              <div className={styles["ctx-cat-body"]}>
                <div className={styles["ctx-filter"]}>
                  <input
                    value={search}
                    maxLength={256}
                    placeholder={t(
                      cat === "tools"
                        ? "tool.search"
                        : "browser.search." + (cat === "system" ? "flat" : cat),
                    )}
                    aria-label={gt("Search")}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setOffset(0);
                    }}
                  />
                  {cat === "tools" && (
                    <select
                      aria-label={gt("Sort")}
                      value={sort}
                      onChange={(e) => {
                        setSort(
                          e.target.value === "name"
                            ? "name"
                            : e.target.value === "size"
                              ? "size"
                              : "recent",
                        );
                        setOffset(0);
                      }}
                    >
                      <option value="recent">{gt("Recent")}</option>
                      <option value="name">{t("tool.sort.name")}</option>
                      <option value="size">{t("tool.sort.size")}</option>
                    </select>
                  )}
                </div>
                {cat === "assistant" && (
                  <div className={styles["ctx-switch"]}>
                    {(["assistant", "reasoning", "call"] as const).map((k) => (
                      <button
                        key={k}
                        className={styles["ctx-toggle"]}
                        aria-pressed={kind === k}
                        onClick={() => {
                          setKind(kind === k ? undefined : k);
                          setOffset(0);
                        }}
                      >
                        {t(
                          "browser.kind." +
                            ({ reasoning: "think", call: "tool", assistant: "answer" } as const)[k],
                        )}
                      </button>
                    ))}
                  </div>
                )}
                {linked && !rows.some((r) => r.key === linked.key) && (
                  <ContentRow
                    {...props}
                    row={linked}
                    open
                    onOpen={() => {
                      setOverride(props.focus);
                      setOpened(cat);
                    }}
                  />
                )}
                {rows.map((row) => (
                  <ContentRow
                    {...props}
                    key={row.key}
                    row={row}
                    open={key === row.key}
                    onOpen={() => {
                      setOverride(props.focus);
                      setOpened(cat);
                      setSelectedKey(key === row.key ? null : row.key);
                    }}
                  />
                ))}
                {focus?.key &&
                  !linked &&
                  page &&
                  !rows.some((r) => r.key === focus.key) &&
                  !categories.some((c) => c === focus.key) && (
                    <Body {...props} bodyKey={focus.key} />
                  )}
                {!page && !query.error && (
                  <p>
                    <T>Loading…</T>
                  </p>
                )}
                {page && !rows.length && !linked && <p>{t("browser.rowNoMatch")}</p>}
                {(offset > 0 || page?.nextOffset != null) && (
                  <div className={styles["ctx-navigation"]}>
                    <button
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - 50))}
                    >
                      {gt("Previous")}
                    </button>
                    <button
                      disabled={page?.nextOffset == null}
                      onClick={() => setOffset(page?.nextOffset ?? offset)}
                    >
                      {gt("Next")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {data?.hasSubmittedPrompt && (
        <ContentRow
          {...props}
          row={{ ...submittedContextPrompt, title: gt("Submitted user request") }}
          open={key === submittedContextPrompt.key}
          onOpen={() => {
            setOverride(props.focus);
            setSelectedKey(key === submittedContextPrompt.key ? null : submittedContextPrompt.key);
          }}
        />
      )}
      {data?.partial && (
        <p>
          <T>Part of the native history is unavailable.</T>
        </p>
      )}
      {data && (
        <p>
          {data.basis === "native"
            ? gt("Native history. Token estimates use saved text before provider truncation.")
            : gt("Showing recorded turn activity. The provider’s full request is unavailable.")}
        </p>
      )}
    </section>
  );
}
function ContentRow(props: Source & { row: ContextEntry; open: boolean; onOpen: () => void }) {
  const m = useMessages(),
    gt = useGT(),
    { row } = props;
  return (
    <article className={styles["ctx-entry"]}>
      <button
        type="button"
        aria-expanded={props.open}
        disabled={!row.expandable && !row.callKey}
        onClick={props.onOpen}
      >
        <ChevronRight className={props.open ? styles["ctx-open"] : undefined} />
        <span className={styles["ctx-tag"]}>{row.title || m(contextKindLabels[row.kind])}</span>
        <span className={styles["ctx-preview"]}>
          {row.preview || m(contextSourceLabels[row.source])}
        </span>
        <small>
          {row.estimatedTokens === null ? gt("Unmeasured") : "≈" + fmt(row.estimatedTokens)}
        </small>
      </button>
      {props.open && (
        <div className={styles["ctx-content"]}>
          <small>{m(contextSourceLabels[row.source])}</small>
          {row.callKey && (
            <>
              <b>{gt("Tool call")}</b>
              <Body
                {...props}
                bodyKey={row.callKey}
                call={row.title || m(contextKindLabels.call)}
              />
            </>
          )}
          {row.expandable && (
            <Body
              {...props}
              bodyKey={row.key}
              schema={row.kind === "schemas"}
              {...(row.kind === "call" ? { call: row.title || m(contextKindLabels.call) } : {})}
              rich={row.kind === "result" || row.kind === "assistant" || row.kind === "user"}
            />
          )}
        </div>
      )}
    </article>
  );
}
function Body(
  props: Source & { bodyKey: string; rich?: boolean; schema?: boolean; call?: string },
) {
  const gt = useGT(),
    [offset, setOffset] = useState(0),
    [markdown, setMarkdown] = useState(false);
  const query = useEnvironmentQuery(
    contextQuery(props.threadRef, props.turn.id, props.revision, {
      view: "body",
      key: props.bodyKey,
      offset,
    }),
  );
  const body = query.data?.view === "body" ? query.data : null;
  const { t } = viewsFor(useLocale());
  if (query.error) return <p role="alert">{query.error}</p>;
  if (!body)
    return (
      <p>
        <T>Loading…</T>
      </p>
    );
  if (!offset && body.nextOffset === null) {
    if (props.call) return <ToolCallCard name={props.call} argsRaw={body.text} />;
    if (props.schema) {
      const schema: unknown = JSON.parse(body.text);
      return (
        <div className={styles["ctx-raw"]}>
          {schema &&
          typeof schema === "object" &&
          "description" in schema &&
          typeof schema.description === "string" ? (
            <p>{schema.description}</p>
          ) : null}
          <ToolSchema
            schema={schema}
            labels={{
              desc: t("tool.desc"),
              title: t("tool.params"),
              empty: t("tool.paramsEmpty"),
              show: t("tool.jsonToggle"),
              hide: t("tool.jsonHide"),
            }}
          />
        </div>
      );
    }
  }
  return (
    <div className={styles["ctx-raw"]}>
      {props.rich && (
        <header>
          <b>{gt("Content")}</b>
          <div className={styles["ctx-switch"]}>
            {[false, true].map((on) => (
              <button
                key={String(on)}
                className={styles["ctx-toggle"]}
                aria-pressed={markdown === on}
                onClick={() => setMarkdown(on)}
              >
                {on ? gt("Markdown") : gt("Raw")}
              </button>
            ))}
          </div>
        </header>
      )}
      {markdown ? (
        <ChatMarkdown text={body.text} cwd={undefined} threadRef={props.threadRef} />
      ) : (
        <pre>{body.text}</pre>
      )}
      {(offset > 0 || body.nextOffset !== null) && (
        <div className={styles["ctx-navigation"]}>
          <button disabled={!offset} onClick={() => setOffset(0)}>
            {gt("Start")}
          </button>
          <button
            disabled={body.nextOffset === null}
            onClick={() => setOffset(body.nextOffset ?? offset)}
          >
            {gt("Continue reading")}
          </button>
        </div>
      )}
    </div>
  );
}
