import { offersBots } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { type BotSummary, type EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { BotIcon, ChevronDownIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds, useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { BotAgentWeeklyUsage } from "./BotAgentWeeklyUsage";

export function useBotEnvironmentIds() {
  const connected = useConnectedEnvironmentIds();
  const configs = useServerConfigs();
  return connected.filter((id) => offersBots(configs.get(id)));
}

const recentBots = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    atom: serverEnvironment.botsDirectory({ environmentId, input: { limit: 5 } }),
  }));
  return Atom.make((get) => {
    const rows: { bot: BotSummary; environmentId: EnvironmentId }[] = [];
    const createEnvironment = ids.find((id) => get(serverEnvironment.botsSave.permissionAtom(id)));
    let total = 0;
    for (const { atom, environmentId } of sources) {
      const s = Option.getOrUndefined(AsyncResult.value(get(atom)));
      if (s) {
        total += s.total;
        rows.push(...s.bots.map((bot) => ({ bot, environmentId })));
      }
    }
    rows.sort(
      (l, r) =>
        Number(r.bot.pinned) - Number(l.bot.pinned) ||
        r.bot.updatedAt.localeCompare(l.bot.updatedAt) ||
        l.bot.id.localeCompare(r.bot.id),
    );
    return { rows: rows.slice(0, 5), total, createEnvironment };
  });
});

function BotSection({ ids }: { ids: readonly EnvironmentId[] }) {
  const gt = useGT();
  const nav = useNavigate();
  const [open, setOpen] = useState(true);
  const { rows, total, createEnvironment } = useAtomValue(recentBots(JSON.stringify(ids)));
  const { environments } = useEnvironments();
  return (
    <section aria-label={gt("Bots")} className="mx-2 my-1 border-b border-border/50 pb-1">
      <div className="flex items-center gap-1">
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={open ? gt("Collapse bots") : gt("Expand bots")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </Button>
        <Link to="/bots" className="flex-1 text-xs font-semibold text-muted-foreground">
          {gt("Bots")}
        </Link>
        {createEnvironment && (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt("New bot")}
            onClick={() =>
              void nav({ to: "/bots", search: { env: createEnvironment, view: "create" } })
            }
          >
            <PlusIcon />
          </Button>
        )}
      </div>
      {open && (
        <div className="space-y-0.5">
          {rows.map(({ bot, environmentId }) => (
            <div key={environmentId + bot.id} className="flex items-center gap-1">
              <Link
                to="/bots"
                search={{ env: environmentId, bot: bot.id }}
                activeProps={{ className: "bg-accent text-accent-foreground" }}
                className="flex flex-1 min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent/60"
              >
                <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{bot.name}</span>
                {rows.some(
                  (row) => row.environmentId !== environmentId && row.bot.name === bot.name,
                ) && (
                  <span className="truncate text-xs text-muted-foreground">
                    {environments.find((e) => e.environmentId === environmentId)?.label ??
                      environmentId}
                  </span>
                )}
              </Link>
              {(bot.needsYou > 0 || (bot.connectorNeedsYou ?? 0) > 0) && (
                <Link
                  to="/bots"
                  search={{
                    env: environmentId,
                    bot: bot.id,
                    view: bot.needsYou > 0 ? "items" : "connectors",
                  }}
                  aria-label={gt("Needs you") + " · " + bot.name}
                  className="rounded px-2 py-1 text-xs font-medium text-warning hover:bg-accent"
                >
                  {bot.needsYou + (bot.connectorNeedsYou ?? 0)}
                </Link>
              )}
            </div>
          ))}
          {total > 5 && (
            <Link to="/bots" className="block px-2 py-1 text-xs text-muted-foreground">
              {gt("View all bots")}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
export function BotSidebarUsage() {
  const ids = useBotEnvironmentIds();
  return ids.length === 0 ? null : (
    <div className="mx-2 mt-1">
      <BotAgentWeeklyUsage environmentIds={ids} />
    </div>
  );
}

export function BotSidebar() {
  const ids = useBotEnvironmentIds();
  return ids.length ? <BotSection ids={ids} /> : null;
}
