import { offersBots } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link, useNavigate, useMatch } from "@tanstack/react-router";
import { type BotSummary, type EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds, useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { BotAvatarTile } from "./orca/BotAvatarTile";
import { BotChatRows, BotNewChat } from "./BotChats";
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
  const match = useMatch({ from: "/_chat/bots", shouldThrow: false });
  const selected = match?.search;
  const configs = useServerConfigs();
  const selectedEnvironment = selected?.env ? ids.find((id) => id === selected.env) : ids[0];
  const [folds, setFolds] = useState<Record<string, boolean>>({});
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
          {rows.map(({ bot, environmentId }) => {
            const key = environmentId + bot.id,
              active =
                selected?.bot === bot.id &&
                (selected.env === environmentId || (!selected.env && ids[0] === environmentId));
            const supported = configs.get(environmentId)?.botChatSessions;
            const expanded = folds[key] ?? active;
            return (
              <div key={key}>
                <div
                  className={
                    "group/bot-row flex min-w-0 items-center gap-1 rounded-md py-1 pl-1 hover:bg-accent " +
                    (active ? "bg-accent" : "")
                  }
                >
                  <Link
                    to="/bots"
                    search={{ env: environmentId, bot: bot.id }}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    <BotAvatarTile name={bot.name} className="size-7 rounded-lg" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{bot.name}</span>
                      {rows.some(
                        (r) => r.environmentId !== environmentId && r.bot.name === bot.name,
                      ) && (
                        <span className="truncate text-xs text-muted-foreground">
                          {environments.find((e) => e.environmentId === environmentId)?.label ??
                            environmentId}
                        </span>
                      )}
                    </span>
                  </Link>
                  {bot.needsYou || bot.connectorNeedsYou ? (
                    <Link
                      to="/bots"
                      search={{
                        env: environmentId,
                        bot: bot.id,
                        view: bot.needsYou ? "items" : "connectors",
                      }}
                      aria-label={gt("Needs you") + " · " + bot.name}
                      className="px-1 text-xs text-warning"
                    >
                      {bot.needsYou + (bot.connectorNeedsYou ?? 0)}
                    </Link>
                  ) : null}
                  {supported && expanded && bot.lifecycle === "active" && (
                    <span className="invisible group-hover/bot-row:visible group-focus-within/bot-row:visible">
                      <BotNewChat env={environmentId} botId={bot.id} />
                    </span>
                  )}
                  {supported && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt("Bot chats") + " · " + bot.name}
                      aria-expanded={expanded}
                      onClick={() => setFolds({ ...folds, [key]: !expanded })}
                    >
                      {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
                    </Button>
                  )}
                </div>
                {supported && expanded && (
                  <BotChatRows
                    env={environmentId}
                    botId={bot.id}
                    selected={active ? selected?.session : undefined}
                    active={active}
                  />
                )}
              </div>
            );
          })}
          {selected?.bot &&
            selectedEnvironment &&
            configs.get(selectedEnvironment)?.botChatSessions &&
            !rows.some(
              (row) => row.bot.id === selected.bot && row.environmentId === selectedEnvironment,
            ) && (
              <SelectedSidebarBot
                key={selected.bot}
                env={selectedEnvironment}
                botId={selected.bot}
                selected={selected.session}
              />
            )}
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
function SelectedSidebarBot({
  env,
  botId,
  selected,
}: {
  env: EnvironmentId;
  botId: string;
  selected?: import("@t3tools/contracts").ThreadId | undefined;
}) {
  const query = useAtomValue(
    serverEnvironment.botsProfile({ environmentId: env, input: { botId } }),
  );
  const bot = Option.getOrUndefined(AsyncResult.value(query));
  return bot ? (
    <div>
      <Link
        to="/bots"
        search={{ env, bot: bot.id }}
        className="block truncate rounded-md px-2 py-1 text-sm font-medium"
      >
        {bot.name}
      </Link>
      <BotChatRows env={env} botId={botId} active selected={selected} />
    </div>
  ) : null;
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
