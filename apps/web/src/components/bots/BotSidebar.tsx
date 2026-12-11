import { Link, useMatch } from "@tanstack/react-router";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useAtom } from "@effect/atom-react";
import { botSectionExpanded } from "./openclaw/sidebarState";
import { useEnvironments } from "../../state/environments";
import { Button } from "../ui/button";
import { BotCreateMenu } from "./BotCreateMenu";
import { useBotEnvironmentIds, usePreferredBotHost } from "./botEnvironments";
import { CollaborationSidebarRows } from "./collaboration/CollaborationDirectorySection";
import { ClawState } from "./openclaw/OpenClawConnection";
import { OpenClawSidebarRows } from "./openclaw/OpenClawDirectory";
import { useClawDirectory } from "./openclaw/shared";

function GatewayState({ env }: { env: EnvironmentId }) {
  const { data } = useClawDirectory(env);
  return data ? <ClawState compact env={env} directory={data} /> : null;
}

export function BotSidebar() {
  const gt = useGT();
  const [open, setOpen] = useAtom(botSectionExpanded);
  const ids = useBotEnvironmentIds();
  const { environments } = useEnvironments();
  const match = useMatch({ from: "/_chat/bots", shouldThrow: false });
  const selected = usePreferredBotHost(ids, match?.search.env);
  if (!selected) return null;
  return (
    <section
      aria-label={gt("Bots")}
      className="mx-2 my-1 flex min-h-0 max-h-[40%] shrink-0 flex-col border-b border-border/50 pb-1"
    >
      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={open ? gt("Collapse bots") : gt("Expand bots")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
        <Link
          to="/bots"
          search={{ env: selected }}
          className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-muted-foreground"
        >
          {gt("Bots")}
          <GatewayState env={selected} />
        </Link>
        <BotCreateMenu env={selected} />
      </div>
      {open && (
        <div className="min-h-0 space-y-0.5 overflow-y-auto overscroll-contain">
          {ids.map((env) => {
            const host = environments.find((entry) => entry.environmentId === env);
            const hostLabel =
              ids.length > 1 && host ? openClawEnvironmentLabel(host, environments) : undefined;
            return (
              <div key={env}>
                <OpenClawSidebarRows env={env} hostLabel={hostLabel} />
                <CollaborationSidebarRows env={env} hostLabel={hostLabel} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
