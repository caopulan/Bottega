import type { ProviderInstanceId, ScopedThreadRef, ServerProvider } from "@t3tools/contracts";
import {
  CONTEXT_SOURCE_NOTE,
  presentContextDetails,
  type activeThreadContext,
} from "@t3tools/client-runtime/state/context-details";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { registerThreadOverlay } from "./threadOverlayRetention";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";

const openContextThread = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-context:dialog"),
);

registerThreadOverlay((key) => {
  if (appAtomRegistry.get(openContextThread) !== key) appAtomRegistry.set(openContextThread, null);
});

export function openThreadContext(threadRef: ScopedThreadRef) {
  appAtomRegistry.set(openContextThread, scopedThreadKey(threadRef));
}

interface ThreadContextDialogProps {
  readonly threadRef: ScopedThreadRef;
  readonly context: ReturnType<typeof activeThreadContext>;
  readonly nextProvider: ProviderInstanceId | null;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly supportsSources: boolean;
}

export function ThreadContextDialogHost(props: ThreadContextDialogProps) {
  const key = scopedThreadKey(props.threadRef);
  const open = useAtomValue(openContextThread, (value) => value === key);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) appAtomRegistry.set(openContextThread, null);
      }}
    >
      {open && <ThreadContextDialog {...props} />}
    </Dialog>
  );
}

function ThreadContextDialog(props: ThreadContextDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const providerThreadId = props.context.thread?.id;
  const query = useEnvironmentQuery(
    props.supportsSources && providerThreadId !== undefined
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
    <DialogPopup className="max-w-md">
      <DialogHeader>
        <DialogTitle>
          <T>Context window</T>
        </DialogTitle>
        <DialogDescription>{detail.owner}</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div>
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
        </div>
        <section className="border-t border-border pt-4">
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
        {detail.switchNotice && (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">{detail.switchNotice}</p>
        )}
      </DialogPanel>
      {props.supportsSources && providerThreadId !== undefined && (
        <DialogFooter variant="bare">
          <Button size="sm" variant="outline" disabled={query.isPending} onClick={query.refresh}>
            <T>Refresh</T>
          </Button>
        </DialogFooter>
      )}
    </DialogPopup>
  );
}
