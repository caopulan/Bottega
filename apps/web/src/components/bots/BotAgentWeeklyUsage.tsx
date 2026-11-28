import { useAtomValue } from "@effect/atom-react";
import { getProviderDisplayName } from "@t3tools/client-runtime/provider-clients";
import {
  normalizeProviderAccentColor,
  resolveProviderInstanceDisplayName,
} from "@t3tools/client-runtime/state/provider-instance-display";
import { type EnvironmentId, type ServerConfig, type ServerProvider } from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  elapsedShare,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { T, useGT } from "gt-react";
import { useEffect } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { barColor } from "../usage/UsageLimits";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

function elapsedPercent(window: LimitPoolWindow, now: number): number | null {
  const shares = window.members.flatMap(({ window: member }) => {
    const elapsed = elapsedShare(member, now);
    return elapsed === null ? [] : [elapsed];
  });
  return shares.length === 0
    ? null
    : Math.round((shares.reduce((sum, share) => sum + share, 0) / shares.length) * 100);
}

function weeklyWindow(pool: LimitPool): LimitPoolWindow | undefined {
  return displayLimitWindows(pool).find((window) => window.kind === "weekly");
}

function poolProvider(providers: readonly ServerProvider[], pool: LimitPool) {
  const agent = getProviderDisplayName(pool.driver);
  return (
    providers.find((provider) => provider.driver === pool.driver) ??
    providers.find((provider) => resolveProviderInstanceDisplayName(provider) === agent)
  );
}

function AgentWeeklyUsageRow({
  pool,
  provider,
  window,
  now,
}: {
  readonly pool: LimitPool;
  readonly provider: ServerProvider | undefined;
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const agent = provider
    ? resolveProviderInstanceDisplayName(provider)
    : getProviderDisplayName(pool.driver);
  const used = window.usedPercent;
  const elapsed = elapsedPercent(window, now);
  const color =
    normalizeProviderAccentColor(provider?.accentColor ?? pool.accounts[0]?.accentColor) ??
    barColor(pool.driver);
  const usageLabel = gt("{label}: {value}", {
    label: agent,
    value: gt("{used}% used", { used }),
  });

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="img"
            tabIndex={0}
            aria-label={usageLabel}
            className="flex min-w-0 cursor-default items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <ProviderInstanceIcon
          driverKind={provider?.driver ?? pool.driver}
          displayName={agent}
          accentColor={provider?.accentColor ?? pool.accounts[0]?.accentColor}
          acpRegistryIconUrl={provider?.iconUrl}
          className="z-auto size-[17px]"
          iconClassName="size-[17px]"
          indicatorBackground="var(--background)"
        />
        <span className="relative h-1.5 min-w-0 flex-1 rounded-full bg-sidebar-foreground/15">
          {used > 0 ? (
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${used}%`, backgroundColor: color }}
            />
          ) : null}
          {elapsed !== null ? (
            <span
              aria-hidden
              data-testid={`agent-weekly-pace-${pool.driver}`}
              className="absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sidebar-foreground ring-1 ring-sidebar"
              style={{ left: `clamp(1px, ${elapsed}%, calc(100% - 1px))` }}
            />
          ) : null}
        </span>
        <span className="shrink-0 text-3xs leading-none font-medium text-sidebar-foreground/80 tabular-nums">
          {used}%
        </span>
      </TooltipTrigger>
      <TooltipPopup>
        <div className="flex flex-col gap-0.5">
          <span className="text-foreground">
            {agent} · {window.label}
          </span>
          <span className="text-muted-foreground">{gt("{used}% used", { used })}</span>
          {elapsed !== null ? (
            <span className="text-muted-foreground">
              <T>The line is where even spending would be.</T>
            </span>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

export function AgentWeeklyUsageGrid({
  environmentId,
  config,
  now,
}: {
  readonly environmentId: EnvironmentId;
  readonly config: Pick<ServerConfig, "providers" | "usageLimitSources">;
  readonly now: number;
}) {
  const gt = useGT();
  const presentations = new Map([
    [
      environmentId,
      {
        entry: { target: { label: "" } },
        serverConfig: config,
      },
    ],
  ]);
  const rows = collectLimitPools(collectLimitAccounts(presentations), now).flatMap((pool) => {
    const window = weeklyWindow(pool);
    return window === undefined ? [] : [{ pool, window }];
  });
  if (rows.length === 0) return null;

  return (
    <section
      aria-label={gt("Usage limits")}
      className={cn(
        "mb-2 grid gap-x-4 gap-y-3 px-2",
        rows.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
      )}
    >
      {rows.map(({ pool, window }) => (
        <AgentWeeklyUsageRow
          key={pool.driver}
          pool={pool}
          provider={poolProvider(config.providers, pool)}
          window={window}
          now={now}
        />
      ))}
    </section>
  );
}

export function BotAgentWeeklyUsage({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const nowMinute = useNowMinute();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes the sidebar environment's provider quotas when it loads
  useEffect(() => {
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);
  if (config === null) return null;
  return (
    <AgentWeeklyUsageGrid
      environmentId={environmentId}
      config={config}
      now={Date.parse(`${nowMinute}:00.000Z`)}
    />
  );
}
