import { useRender } from "@base-ui/react/use-render";
import {
  resolveSidebarSessionFrame,
  sidebarStatusHasFlow,
  type SidebarThreadStatus,
} from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { msg, useMessages } from "gt-react";
import type { ReactElement, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { textDirection } from "~/textDirection";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { sidebarSessionSurfaceClassName } from "./SidebarSessionRowVisuals";

const statusLabels = {
  preparing: msg("Setting up"),
  working: msg("Working", { $context: "thread status" }),
  waiting: msg("Waiting", { $context: "thread status" }),
  approval: msg("Approval", { $context: "thread status: needs approval" }),
  input: msg("Input", { $context: "thread status: needs user input" }),
  request: msg("Request", { $context: "thread status: guest request" }),
  limited: msg("Limited", { $context: "thread status: usage limited" }),
  failed: msg("Failed", { $context: "thread status" }),
  done: msg("Done", { $context: "thread status" }),
};

export function SidebarSubsessionRow({
  rowKey,
  parentKey,
  title,
  avatars,
  active,
  status,
  unread = false,
  render,
}: {
  readonly rowKey: string;
  readonly parentKey: string;
  readonly title: string;
  readonly avatars: ReactNode;
  readonly active: boolean;
  readonly status: SidebarThreadStatus;
  readonly unread?: boolean;
  readonly render: ReactElement;
}) {
  const m = useMessages();
  const frame = resolveSidebarSessionFrame({ status, unread, woke: false });
  const flow = sidebarStatusHasFlow(frame);
  const label =
    status === "ready" ? (unread ? m(statusLabels.done) : null) : m(statusLabels[status]);
  const row = useRender({
    defaultTagName: "button",
    render,
    ref: flow ? observeVisibleAnimation : undefined,
    props: {
      "aria-current": active ? "page" : undefined,
      "aria-label": label ? `${title}, ${label}` : title,
      "data-sidebar-row": rowKey,
      "data-sidebar-parent": parentKey,
      "data-sidebar-subsession": "",
      "data-session-status": frame,
      "data-session-flow": flow ? "" : undefined,
      className: cn(
        sidebarSessionSurfaceClassName({ active }),
        "flex h-7.5 min-w-0 items-center gap-2 px-2",
      ),
      children: (
        <>
          {avatars}
          <span
            className="min-w-0 flex-1 truncate text-start text-sm/5 font-medium"
            dir={textDirection(title)}
          >
            {title}
          </span>
          {label && (
            <span
              className={cn(
                "shrink-0 text-xs text-secondary-label",
                (status === "working" || status === "preparing") && "text-info-foreground",
              )}
            >
              {label}
            </span>
          )}
        </>
      ),
    },
  });

  return (
    <Tooltip>
      <TooltipTrigger render={row} />
      <TooltipPopup>{title}</TooltipPopup>
    </Tooltip>
  );
}
