import styles from "./context/context.module.css";
import type {
  ProviderInstanceId,
  ScopedThreadRef,
  ServerProvider,
} from "@renaissancemind/contracts";
import {
  CONTEXT_SOURCE_NOTE,
  presentContextDetails,
  type activeThreadContext,
} from "@renaissancemind/client-runtime/state/context-details";
import { useState } from "react";
import { RotateCw } from "lucide-react";
import { ContextHistoryBrowser } from "./ContextHistoryBrowser";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import type { ContextTabView } from "../../rightPanelStore";
export interface ContextPanelProps {
  readonly view?: ContextTabView | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly context: ReturnType<typeof activeThreadContext>;
  readonly nextProvider: ProviderInstanceId | null;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly supportsSources: boolean;
  readonly supportsExplorer: boolean;
}

export default function ThreadContextPanel(props: ContextPanelProps) {
  const [overview, setOverview] = useState(false);
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const providerThreadId = props.context.thread?.id;
  const query = useEnvironmentQuery(
    (overview || !props.supportsExplorer) && props.supportsSources && providerThreadId !== undefined
      ? orchestrationEnvironment.contextSources({
          environmentId: props.threadRef.environmentId,
          input: {
            threadId: props.threadRef.threadId,
            providerThreadId,
            revision: props.context.revision,
          },
        })
      : null,
  );
  const detail = presentContextDetails(
    props.context,
    props.providers,
    props.nextProvider,
    query.data,
    locale,
    m,
  );
  return (
    <section
      aria-label={gt("Context window")}
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div
        className={[
          styles["ctx-root"],
          "min-h-0",
          "flex-1",
          "overflow-auto",
          "overscroll-contain",
        ].join(" ")}
      >
        {props.supportsExplorer && (
          <ContextHistoryBrowser
            threadRef={props.threadRef}
            progress={props.context.traceRevision}
            view={props.view}
            current={{
              instance: props.context.instanceId,
              owner: detail.owner,
              used: props.context.usage?.usedTokens ?? null,
              max: props.context.usage?.maxTokens ?? null,
              total: detail.total,
              switchNotice: detail.switchNotice,
            }}
          />
        )}
        <section className={styles["ctx-card"]}>
          <header className={styles["ctx-card-head"]}>
            <h3>
              <T>Usage breakdown</T>
            </h3>
            <span>{detail.owner}</span>
          </header>
          <button
            className={styles["ctx-usage"]}
            type="button"
            aria-label={gt("Usage breakdown")}
            aria-expanded={overview || !props.supportsExplorer}
            onClick={() => setOverview(!overview)}
          >
            <b>{detail.total}</b>
            {detail.percentage !== null && (
              <span>{gt("{used}% used", { used: Math.round(detail.percentage) })}</span>
            )}
          </button>
          {detail.switchNotice && <p>{detail.switchNotice}</p>}
          {(overview || !props.supportsExplorer) && (
            <>
              {detail.usageRows.length > 0 && (
                <dl className="mt-3 space-y-1 text-sm">
                  {detail.usageRows.map((row) => (
                    <div
                      key={row.label}
                      className={
                        row.subset
                          ? "flex justify-between ps-4 text-xs text-muted-foreground"
                          : "flex justify-between font-medium"
                      }
                    >
                      <dt>{row.label}</dt>
                      <dd className="tabular-nums">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <section className="mt-3 border-t border-border pt-3">
                <h3 className="mb-2 text-sm font-medium">
                  <T>Saved content in this session</T>
                </h3>
                {query.error ? (
                  <p role="alert" className="text-sm text-destructive-foreground">
                    {query.error}
                  </p>
                ) : !props.supportsSources ? (
                  <p className="text-sm text-muted-foreground">
                    <T>Update the environment server to see content estimates.</T>
                  </p>
                ) : query.isPending && !query.data ? (
                  <p className="text-sm text-muted-foreground">
                    <T>Loading…</T>
                  </p>
                ) : detail.rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    <T>No saved content to measure yet.</T>
                  </p>
                ) : (
                  <>
                    <dl className="divide-y divide-border/60">
                      {detail.rows.map((row) => (
                        <div
                          key={row.label}
                          className="flex items-baseline justify-between gap-3 py-1.5 text-sm"
                        >
                          <dt>
                            {row.label}{" "}
                            <span className="ms-1 text-xs text-muted-foreground">{row.count}</span>
                          </dt>
                          <dd className="shrink-0 tabular-nums text-muted-foreground">
                            {row.tokens ?? gt("Unmeasured")}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {m(CONTEXT_SOURCE_NOTE)}
                    </p>
                  </>
                )}
              </section>
              {detail.handoff && <p className="text-sm text-muted-foreground">{detail.handoff}</p>}
              {props.supportsSources && providerThreadId !== undefined && (
                <div className="mt-3">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={query.isPending}
                    onClick={query.refresh}
                  >
                    <RotateCw />
                    <T>Refresh</T>
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
