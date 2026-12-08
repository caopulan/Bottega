import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef, ShowAiPageTarget } from "@renaissancemind/contracts";
import { showAiPageUrl, type ShowAiCardTarget } from "@renaissancemind/shared/showAiPageLink";
import { useGT } from "gt-react";
import { ArrowUpRight, ChevronDown, Library, PanelRightOpen } from "lucide-react";
import { useState } from "react";

import showAiLogo from "../../assets/showai-logo.svg";
import { applyPreviewServerSnapshot } from "../../previewStateStore";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";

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
  label,
  compactLabel = false,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly label: string;
  readonly compactLabel?: boolean;
}) {
  const { environmentId } = threadRef;
  const gt = useGT();
  const allowed = useAtomValue(serverEnvironment.showAiOpen.permissionAtom(environmentId));
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const open = useOpenShowAi();
  const [pending, setPending] = useState(false);
  if (!allowed || !config?.environment.capabilities.showAiWorkbench) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      className="min-w-0 max-w-full justify-start"
      aria-label={gt("Open ShowAI workbench")}
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await open(threadRef).finally(() => setPending(false));
      }}
    >
      <Library />
      <span className={compactLabel ? "hidden truncate sm:inline" : "truncate"}>{label}</span>
    </Button>
  );
}

export function ShowAiCard({
  threadRef,
  page,
  compact,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly page: ShowAiCardTarget;
  readonly compact?: boolean;
}) {
  const { environmentId } = threadRef;
  const panelAllowed = useAtomValue(serverEnvironment.showAiOpen.permissionAtom(environmentId));
  const desktopAllowed = useAtomValue(
    serverEnvironment.showAiOpenDesktop.permissionAtom(environmentId),
  );
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const open = useOpenShowAi();
  const desktop = useAtomCommand(serverEnvironment.showAiOpenDesktop, "open in ShowAI");
  const supported = config?.environment.capabilities.showAiWorkbench === true;
  const target = {
    projectId: page.projectId,
    pageId: page.pageId,
    ...(page.blockId && { blockId: page.blockId }),
  };
  return (
    <ShowAiDocumentCard
      page={page}
      compact={compact}
      openPanel={panelAllowed && supported ? () => open(threadRef, target) : undefined}
      openDesktop={
        desktopAllowed && supported ? () => desktop({ environmentId, input: target }) : undefined
      }
      desktopHref={desktopAllowed && !supported ? showAiPageUrl(page) : undefined}
    />
  );
}

export function ShowAiDocumentCard({
  page,
  compact,
  openPanel,
  openDesktop,
  desktopHref,
}: {
  readonly page: ShowAiCardTarget;
  readonly compact?: boolean | undefined;
  readonly openPanel?: (() => Promise<unknown>) | undefined;
  readonly openDesktop?: (() => Promise<unknown>) | undefined;
  readonly desktopHref?: string | undefined;
}) {
  const gt = useGT();
  const [pending, setPending] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setPending(true);
    await action().finally(() => setPending(false));
  };
  const contents = (
    <>
      <img src={showAiLogo} alt="" className={compact ? "size-5 shrink-0" : "size-8 shrink-0"} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{page.title}</span>
        {page.breadcrumb?.length ? (
          <span className="truncate text-xs text-muted-foreground">
            {page.breadcrumb.join(" / ")}
          </span>
        ) : null}
        {page.description ? (
          <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {page.description}
          </span>
        ) : null}
      </span>
    </>
  );
  const bodyClass =
    "flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-md px-2 py-1.5 text-start text-sm focus-visible:outline-2 focus-visible:outline-ring";
  const primary = openPanel ?? openDesktop;
  return (
    <div
      role="group"
      aria-label={page.title}
      className={
        compact
          ? "flex min-w-0 flex-1 items-center"
          : "flex w-full min-w-0 items-center gap-2 rounded-lg border bg-card p-1.5"
      }
    >
      {primary ? (
        <button
          type="button"
          className={bodyClass}
          disabled={pending}
          onClick={() => void run(primary)}
        >
          {contents}
        </button>
      ) : desktopHref ? (
        <a className={bodyClass} href={desktopHref}>
          {contents}
        </a>
      ) : (
        <span className={bodyClass}>{contents}</span>
      )}
      {primary || desktopHref ? (
        <Menu>
          <MenuTrigger render={<Button variant="outline" size="compact" />} disabled={pending}>
            {gt("Open", { $context: "verb, opens a document" })}
            <ChevronDown aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            {openPanel ? (
              <MenuItem onClick={() => void run(openPanel)}>
                <PanelRightOpen />
                <MenuItemLabel>{gt("Open in Bottega side panel")}</MenuItemLabel>
              </MenuItem>
            ) : null}
            {openDesktop || desktopHref ? (
              <MenuItem
                {...(openDesktop
                  ? { onClick: () => void run(openDesktop) }
                  : { render: <a href={desktopHref} /> })}
              >
                <ArrowUpRight />
                <MenuItemLabel>{gt("Open in ShowAI")}</MenuItemLabel>
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      ) : null}
    </div>
  );
}
