import { useGT } from "gt-react";
import { InlineButton } from "../ui/button";

export function SidebarSessionHistoryActions(props: {
  onShowMore?: (() => void) | undefined;
  onCollapse?: (() => void) | undefined;
  loading?: boolean;
  retry?: (() => void) | undefined;
}) {
  const gt = useGT();
  if (!props.onShowMore && !props.onCollapse && !props.loading && !props.retry) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 ps-9 text-xs">
      {props.loading ? (
        <span role="status" className="text-sidebar-muted-foreground">
          {gt("Loading")}
        </span>
      ) : props.retry ? (
        <InlineButton tone="muted" onClick={props.retry}>
          {gt("Could not load older threads. Retry")}
        </InlineButton>
      ) : props.onShowMore ? (
        <InlineButton tone="muted" onClick={props.onShowMore}>
          {gt("Show more")}
        </InlineButton>
      ) : null}
      {props.onCollapse && (
        <InlineButton tone="muted" onClick={props.onCollapse}>
          {gt("Show fewer")}
        </InlineButton>
      )}
    </div>
  );
}
