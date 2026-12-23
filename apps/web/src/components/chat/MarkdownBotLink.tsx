import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@renaissancemind/contracts";
import {
  botLinkSearch,
  formatBotLink,
  resolveBotLink,
  type BotLink,
} from "@renaissancemind/shared/botLinks";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon, UsersIcon } from "lucide-react";
import { useEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useBotEnvironmentIds } from "../bots/botEnvironments";
import { useClawDirectory } from "../bots/openclaw/shared";
import { useLinkedEnvironments } from "../../state/peerLinks";
import { ConversationCard } from "./ConversationCard";
import { ContextChip, ContextChipLabel } from "../ContextChip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function MarkdownBotLink(props: {
  readonly link: BotLink;
  readonly via: EnvironmentId | null;
  readonly label: string | null;
  readonly legacy: boolean;
  readonly card: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const ids = useBotEnvironmentIds();
  const bindings = useAtomValue(
    serverEnvironment.openClawBindings(props.legacy ? JSON.stringify(ids) : "[]"),
  );
  const target = resolveBotLink(props.link, bindings);
  const host = useEnvironment(target.environmentId);
  const via = !host && props.via && props.via !== target.environmentId ? props.via : undefined;
  const room = target.view === "room";
  const linkedHost = useLinkedEnvironments(via ?? null, target.environmentId).get(
    target.environmentId,
  );
  const { data } = useClawDirectory(target.environmentId, !room && !!host && props.card);
  const agent =
    !room && data?.bindingId === target.bindingId
      ? data.agents.find((entry) => entry.id === target.agentId)
      : undefined;
  const label = props.label ?? (room ? gt("Bot room") : agent?.name || target.agentId);
  const copyMarkdown = formatBotLink(target, label);
  const trigger = (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        void navigate({
          to: "/bots",
          search: { ...botLinkSearch(target), ...(via && { via }) },
        });
      }}
    />
  );
  if (props.card) {
    return (
      <ConversationCard
        kind={room ? "room" : "bot"}
        title={label}
        environmentId={target.environmentId}
        hostLabel={host?.label ?? linkedHost}
        source={agent?.name}
        copyMarkdown={copyMarkdown}
        render={trigger}
      />
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ContextChip
            kind={room ? "thread" : "openclaw"}
            className="rounded-md border border-current/15 bg-current/5 px-1.5 py-0.5 align-middle"
            data-markdown-copy={copyMarkdown}
            render={trigger}
          >
            {room ? <UsersIcon /> : <BotIcon />}
            <ContextChipLabel>{label}</ContextChipLabel>
          </ContextChip>
        }
      />
      <TooltipPopup>{host ? `${label} · ${host.label}` : label}</TooltipPopup>
    </Tooltip>
  );
}
