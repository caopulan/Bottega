import { useRender } from "@base-ui/react/use-render";
import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { BotIcon, ChevronRightIcon, MessagesSquareIcon, UsersRoundIcon } from "lucide-react";
import type { ReactElement } from "react";
import { cn } from "~/lib/utils";
import { useEnvironmentIdentities, useEnvironmentMachines } from "~/state/environments";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";

const kinds = {
  thread: { icon: MessagesSquareIcon, color: "bg-blue-500/10 text-blue-600 dark:text-blue-300" },
  bot: { icon: BotIcon, color: "bg-teal-500/12 text-teal-700 dark:text-teal-300" },
  room: { icon: UsersRoundIcon, color: "bg-violet-500/10 text-violet-600 dark:text-violet-300" },
};

export function ConversationCard(props: {
  readonly kind: keyof typeof kinds;
  readonly title: string;
  readonly environmentId: EnvironmentId;
  readonly hostLabel?: string | undefined;
  readonly source?: string | undefined;
  readonly copyMarkdown: string | undefined;
  readonly render: ReactElement;
}) {
  const gt = useGT();
  const hosts = useEnvironmentIdentities();
  const machine = useEnvironmentMachines().get(props.environmentId);
  const identity = hosts.find((entry) => entry.environmentId === props.environmentId);
  const host = identity ? openClawEnvironmentLabel(identity, hosts) : props.hostLabel;
  const { icon: Icon, color } = kinds[props.kind];
  const type =
    props.kind === "room" ? gt("Bot room") : props.kind === "bot" ? "OpenClaw" : gt("Thread");
  const source = props.source && props.source !== props.title ? props.source : type;
  return useRender({
    defaultTagName: "span",
    render: props.render,
    props: {
      "data-conversation-card": props.kind,
      "data-markdown-copy": props.copyMarkdown,
      className:
        "group/conversation my-2 flex w-96 max-w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 text-start text-foreground! no-underline! shadow-xs transition-colors first:mt-0 last:mb-0 hover:border-foreground/25 hover:bg-accent hover:bg-none! focus-visible:bg-none! focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      children: (
        <>
          <span
            aria-hidden
            className={cn("grid size-10 shrink-0 place-items-center rounded-xl", color)}
          >
            <Icon className="size-5" strokeWidth={1.8} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-2 text-sm leading-5 font-semibold wrap-anywhere" dir="auto">
              {props.title}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground">
              <span className="max-w-[48%] truncate" dir="auto">
                {source}
              </span>
              {host && (
                <>
                  <span aria-hidden>·</span>
                  {machine && (
                    <EnvironmentMachineIcon
                      kind={machine}
                      aria-hidden
                      className="size-3.5 shrink-0"
                    />
                  )}
                  <span className="truncate" dir="auto">
                    {host}
                  </span>
                </>
              )}
            </span>
          </span>
          <ChevronRightIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground group-hover/conversation:text-foreground rtl:rotate-180"
          />
        </>
      ),
    },
  });
}
