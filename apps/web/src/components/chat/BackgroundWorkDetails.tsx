import type {
  EnvironmentId,
  OrchestrationV2PendingBackgroundTask,
  ThreadId,
} from "@renaissancemind/contracts";
import type { SideThreadOpenIntent } from "@renaissancemind/client-runtime/side-thread";
import type { ThreadStructure } from "@renaissancemind/client-runtime/state/shell";
import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import {
  backgroundWorkThreadStatus,
  isPullRequestWatchTask,
} from "@renaissancemind/shared/orchestrationV2PendingBackgroundWork";
import { T, useGT } from "gt-react";
import { useSideThreadTrigger } from "../../hooks/useSideThreadTrigger";
import { InlineButton } from "../ui/button";
import { SubagentTurnItemLink } from "./V2LifecycleRow";
import { WatchedPullRequests } from "./ThreadDetailsPrRows";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";

export function BackgroundWorkDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>;
  readonly turnItems: ThreadStructure["turnItems"];
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const kindLabel = (kind: string) => {
    switch (kind) {
      case "subagent":
        return gt("subagent", { $context: "kind of background work" });
      case "command":
        return gt("command", { $context: "kind of background work" });
      case "monitor":
        return gt("monitor", { $context: "kind of background work" });
      case "background_task":
        return gt("background task", { $context: "kind of background work" });
      default:
        return kind.replaceAll("_", " ");
    }
  };
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const watches = props.tasks.filter(isPullRequestWatchTask);
  const rows = props.tasks
    .filter((task) => !isPullRequestWatchTask(task))
    .map((task) => {
      const nativeId = task.nativeItemId ?? task.taskId;
      const item = props.turnItems.findLast((candidate) =>
        task.itemId !== undefined
          ? candidate.id === task.itemId
          : candidate.id === nativeId ||
            candidate.nativeItemRef?.nativeId === nativeId ||
            (task.kind === "subagent" &&
              candidate.type === "subagent" &&
              candidate.subagentId === task.taskId),
      );
      const command = task.command ?? (item?.type === "command_execution" ? item.input : undefined);
      const description = task.description?.trim();
      const title =
        description && description !== command?.trim()
          ? description
          : command
            ? gt("Command", { $context: "title of a background shell command" })
            : kindLabel(task.kind);
      const status = (
        <span className="shrink-0 text-xs text-muted-foreground">
          {backgroundWorkThreadStatus([task]) === "waiting"
            ? gt("Waiting", { $context: "status of background work" })
            : gt("Running", { $context: "status of background work" })}
        </span>
      );
      if (task.kind === "subagent" && item?.type === "subagent") {
        return (
          <SubagentTurnItemLink
            key={task.taskId}
            item={item}
            environmentId={props.environmentId}
            onOpenThread={props.onOpenThread}
          />
        );
      }
      const childThreadId = task.kind === "subagent" ? task.childThreadId : undefined;
      const output =
        streamsOutput && item?.type === "command_execution" && item.status === "running" ? (
          <CommandOutputPanel
            environmentId={props.environmentId}
            threadId={task.sourceThreadId ?? item.threadId}
            itemId={item.id}
            resizable="compact"
          />
        ) : null;
      return (
        <section key={task.taskId} className="space-y-1 text-xs">
          <div className="flex items-baseline gap-2">
            <h3 className="min-w-0 flex-1 font-medium wrap-anywhere">{title}</h3>
            {status}
            {childThreadId ? (
              <InlineButton
                {...trigger((intent) => props.onOpenThread(childThreadId, undefined, intent))}
              >
                <T>Open subagent</T>
              </InlineButton>
            ) : null}
          </div>
          {command || output ? (
            <ShellCommandBlock command={command}>{output}</ShellCommandBlock>
          ) : null}
        </section>
      );
    });
  return (
    <div className="space-y-2 py-1">
      {rows}
      {watches.length > 0 ? (
        <WatchedPullRequests
          threadRef={scopeThreadRef(props.environmentId, props.threadId)}
          watches={watches}
        />
      ) : null}
    </div>
  );
}
