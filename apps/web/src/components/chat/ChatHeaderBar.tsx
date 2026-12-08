import type { ComponentProps } from "react";
import { ChevronDownIcon } from "lucide-react";
import { textDirection } from "~/textDirection";
import { WorkspaceBreadcrumbText } from "../WorkspaceBreadcrumb";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

export function ChatHeaderBar({
  reserveNativeControls,
  ...props
}: Pick<ComponentProps<"header">, "ref" | "children"> & { reserveNativeControls: boolean }) {
  return (
    <header
      {...props}
      data-chat-header
      className={cn(
        "relative select-none bg-background [[data-panel-animations=true]_&]:motion-safe:transition-[padding-left] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-out",
        isElectron
          ? cn(
              "drag-region flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center px-3 sm:px-5",
              reserveNativeControls && "wco:pr-(--workspace-native-controls-inset)",
            )
          : "flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center pl-(--workspace-gutter-start) pr-(--workspace-gutter-end)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    />
  );
}

export function ConversationTitleButton({
  title,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children" | "title"> & { title: string }) {
  return (
    <button
      type="button"
      className={cn(
        "group/thread-title inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-sm text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <h2 className="min-w-0" dir={textDirection(title)}>
        <WorkspaceBreadcrumbText>{title}</WorkspaceBreadcrumbText>
      </h2>
      <ChevronDownIcon
        aria-hidden
        data-thread-title-chevron
        className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/thread-title:opacity-100 group-focus-visible/thread-title:opacity-100"
      />
    </button>
  );
}
