import type { ProviderInstanceId, ScopedThreadRef, ServerProvider } from "@t3tools/contracts";
import {
  CONTEXT_SOURCE_NOTE,
  presentContextDetails,
  type activeThreadContext,
} from "@t3tools/client-runtime/state/context-details";
import { useState } from "react";
import { ChartPie, RotateCw } from "lucide-react";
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
      <div className="shrink-0 border-b border-border px-4 pt-4 pb-3">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ChartPie className="size-3.5" />
          <span>{gt("Current context · {agent}", { agent: detail.owner })}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-base font-semibold tabular-nums">{detail.total}</span>
          {detail.percentage !== null && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {gt("{used}% used", { used: Math.round(detail.percentage) })}
            </span>
          )}
        </div>
        {detail.percentage !== null && (
          <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${detail.percentage}%` }}
            />
          </div>
        )}
        {detail.switchNotice && (
          <p className="mt-2 text-xs text-muted-foreground">{detail.switchNotice}</p>
        )}
      </div>
      {props.supportsExplorer && (
        <div className="flex shrink-0 gap-1 border-b border-border px-3 py-2">
          <Button
            size="xs"
            variant={!overview ? "secondary" : "ghost"}
            aria-pressed={!overview}
            onClick={() => setOverview(false)}
          >
            <T>Context browser</T>
          </Button>
          <Button
            size="xs"
            variant={overview ? "secondary" : "ghost"}
            aria-pressed={overview}
            onClick={() => setOverview(true)}
          >
            <T>Usage breakdown</T>
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 py-3">
        {!overview && props.supportsExplorer ? (
          <ContextHistoryBrowser
            threadRef={props.threadRef}
            revision={props.context.revision}
            progress={props.context.traceRevision}
            view={props.view}
            providers={props.providers}
          />
        ) : (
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
      </div>
    </section>
  );
}
