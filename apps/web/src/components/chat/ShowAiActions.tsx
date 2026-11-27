import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef, ShowAiPageTarget } from "@t3tools/contracts";
import type { ShowAiCardTarget } from "@t3tools/shared/showAiPageLink";
import { useGT } from "gt-react";
import { ArrowUpRight, FileText, Library } from "lucide-react";
import { useState } from "react";

import { applyPreviewServerSnapshot } from "../../previewStateStore";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

export function useOpenShowAi() {
  const open = useAtomCommand(serverEnvironment.showAiOpen, "open ShowAI");
  return async (ref: ScopedThreadRef, page?: ShowAiPageTarget) => {
    const host = rightPanelHostRef(ref);
    const result = await open({
      environmentId: host.environmentId,
      input: { threadId: host.threadId, ...(page ? { page } : {}) },
    });
    if (result._tag !== "Success") return false;
    applyPreviewServerSnapshot(host, result.value);
    useRightPanelStore.getState().openBrowser(host, result.value.tabId);
    return true;
  };
}

export function ShowAiOpenButton({
  threadRef,
  page,
  label,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly page?: ShowAiCardTarget;
  readonly label: string;
}) {
  const { environmentId } = threadRef;
  const gt = useGT();
  const allowed = useAtomValue(serverEnvironment.showAiOpen.permissionAtom(environmentId));
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const open = useOpenShowAi();
  const [pending, setPending] = useState(false);
  if (!allowed || !config?.environment.capabilities.showAiWorkbench) return null;
  const hint = page
    ? gt("Open {title} in side panel", { title: page.title })
    : gt("Open ShowAI workbench");
  const Icon = page ? FileText : Library;
  return (
    <Button
      size="sm"
      variant="ghost"
      className="min-w-0 max-w-full justify-start"
      aria-label={hint}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await open(threadRef, page).finally(() => setPending(false));
      }}
    >
      <Icon />
      <span className="truncate">{label}</span>
    </Button>
  );
}

export function ShowAiCard({
  threadRef,
  page,
  compact,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly page: ShowAiCardTarget & { readonly url: string };
  readonly compact?: boolean;
}) {
  const gt = useGT();
  const allowed = useAtomValue(
    serverEnvironment.showAiOpen.permissionAtom(threadRef.environmentId),
  );
  const desktopAllowed = useAtomValue(
    serverEnvironment.showAiOpenDesktop.permissionAtom(threadRef.environmentId),
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const desktop = useAtomCommand(serverEnvironment.showAiOpenDesktop, "open in ShowAI");
  const supported = config?.environment.capabilities.showAiWorkbench === true;
  const [pending, setPending] = useState(false);
  const desktopLabel = gt("Open in ShowAI");
  return (
    <div
      className={
        compact
          ? "flex min-w-0 flex-1 items-center"
          : "flex max-w-full flex-wrap items-center gap-1 rounded-lg border bg-card p-1"
      }
    >
      {allowed && supported ? (
        <ShowAiOpenButton threadRef={threadRef} page={page} label={page.title} />
      ) : (
        <span className="truncate px-2 text-sm">{page.title}</span>
      )}
      {desktopAllowed &&
        (supported ? (
          <Button
            size={compact ? "icon-xs" : "sm"}
            variant="ghost"
            aria-label={desktopLabel}
            disabled={pending}
            onClick={async () => {
              setPending(true);
              await desktop({
                environmentId: threadRef.environmentId,
                input: {
                  projectId: page.projectId,
                  pageId: page.pageId,
                  ...(page.blockId ? { blockId: page.blockId } : {}),
                },
              }).finally(() => setPending(false));
            }}
          >
            <ArrowUpRight />
            {compact ? null : desktopLabel}
          </Button>
        ) : (
          <a href={page.url} aria-label={desktopLabel}>
            <ArrowUpRight className="size-4" />
          </a>
        ))}
    </div>
  );
}
