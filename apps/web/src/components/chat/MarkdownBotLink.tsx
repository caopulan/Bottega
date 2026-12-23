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
import { ContextChip, ContextChipLabel } from "../ContextChip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function MarkdownBotLink(props: {
  readonly link: BotLink;
  readonly via: EnvironmentId | null;
  readonly label: string | null;
  readonly legacy: boolean;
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
  const label = props.label ?? (room ? gt("Bot room") : target.agentId);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ContextChip
            kind={room ? "thread" : "openclaw"}
            data-markdown-copy={formatBotLink(target, label)}
            render={
              <button
                type="button"
                onClick={() => {
                  void navigate({
                    to: "/bots",
                    search: { ...botLinkSearch(target), ...(via && { via }) },
                  });
                }}
              />
            }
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
