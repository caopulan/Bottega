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
import { useGT } from "gt-react";
import { type RefObject, useEffect, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { useEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { barColor, ResetCreditDialog, useResetCredit } from "../usage/UsageLimits";
import { UsageLimitAccountDetails } from "../usage/UsageLimitsPooled";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

function remainingTimePercent(window: LimitPoolWindow, now: number): number | null {
  const shares = window.members.flatMap(({ window: member }) => {
    const elapsed = elapsedShare(member, now);
    return elapsed === null ? [] : [1 - elapsed];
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
  environmentId,
  popupAnchor,
  open,
  onOpenChange,
  pool,
  provider,
  window,
  now,
}: {
  readonly environmentId: EnvironmentId;
  readonly popupAnchor: RefObject<HTMLElement | null>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly pool: LimitPool;
  readonly provider: ServerProvider | undefined;
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const redeem = useResetCredit(environmentId);
  const agent = provider
    ? resolveProviderInstanceDisplayName(provider)
    : getProviderDisplayName(pool.driver);
  const remaining = window.remainingPercent;
  const timeLeft = remainingTimePercent(window, now);
  const color =
    normalizeProviderAccentColor(provider?.accentColor ?? pool.accounts[0]?.accentColor) ??
    barColor(pool.driver);
  const usageLabel = gt("{label}: {value}", {
    label: agent,
    value: gt("{remaining}% left", { remaining }),
  });

  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          openOnHover
          render={
            <button
              type="button"
              aria-label={usageLabel}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <ProviderInstanceIcon
            driverKind={provider?.driver ?? pool.driver}
            displayName={agent}
            accentColor={provider?.accentColor ?? pool.accounts[0]?.accentColor}
            acpRegistryIconUrl={provider?.iconUrl}
            className="z-auto size-3.5"
            iconClassName="size-3.5"
            indicatorBackground="var(--background)"
          />
          <span className="relative h-1.5 min-w-0 flex-1 rounded-full bg-sidebar-foreground/15">
            {remaining > 0 ? (
              <span
                aria-hidden
                data-testid={`agent-weekly-fill-${pool.driver}`}
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${remaining}%`, backgroundColor: color }}
              />
            ) : null}
            {timeLeft !== null ? (
              <span
                aria-hidden
                data-testid={`agent-weekly-pace-${pool.driver}`}
                className="absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sidebar-foreground ring-1 ring-sidebar"
                style={{ left: `clamp(1px, ${timeLeft}%, calc(100% - 1px))` }}
              />
            ) : null}
          </span>
          <span className="shrink-0 text-3xs leading-none font-medium text-sidebar-foreground/80 tabular-nums">
            {remaining}%
          </span>
        </PopoverTrigger>
        <PopoverPopup anchor={popupAnchor} side="bottom" align="start" sideOffset={6}>
          <div className="flex flex-col gap-3">
            {window.members.map(({ account, window: memberWindow }) => (
              <div
                key={account.key}
                className="not-first:border-t not-first:border-border/60 not-first:pt-3"
              >
                <UsageLimitAccountDetails
                  account={account}
                  window={memberWindow}
                  reset={window.resets.find((reset) => reset.member.account.key === account.key)}
                  now={now}
                  redeem={account.redeem ? redeem : null}
                  onRedeem={(choice) => {
                    onOpenChange(false);
                    redeem.confirm(choice);
                  }}
                />
              </div>
            ))}
            {redeem.busy || redeem.status ? (
              <span role="status" className="text-xs text-muted-foreground">
                {redeem.busy ? gt("Using reset credit…") : redeem.status}
              </span>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
    </>
  );
}

export function AgentWeeklyUsageGrid({
  environmentId,
  environmentLabel = "",
  config,
  now,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel?: string;
  readonly config: Pick<ServerConfig, "providers" | "usageLimitSources">;
  readonly now: number;
}) {
  const gt = useGT();
  const popupAnchor = useRef<HTMLElement>(null);
  const [activeDriver, setActiveDriver] = useState<LimitPool["driver"] | null>(null);
  const presentations = new Map([
    [
      environmentId,
      {
        entry: { target: { label: environmentLabel } },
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
      ref={popupAnchor}
      aria-label={gt("Usage limits")}
      className={cn(
        "mb-2 grid gap-x-4 gap-y-3 px-2",
        rows.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
      )}
    >
      {rows.map(({ pool, window }) => (
        <AgentWeeklyUsageRow
          key={pool.driver}
          environmentId={environmentId}
          popupAnchor={popupAnchor}
          open={activeDriver === pool.driver}
          onOpenChange={(open) =>
            setActiveDriver((current) =>
              open ? pool.driver : current === pool.driver ? null : current,
            )
          }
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
  const environment = useEnvironment(environmentId);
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
      environmentLabel={environment?.label ?? ""}
      config={config}
      now={Date.parse(`${nowMinute}:00.000Z`)}
    />
  );
}
