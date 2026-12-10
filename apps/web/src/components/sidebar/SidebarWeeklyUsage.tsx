import { useAtomValue } from "@effect/atom-react";
import { type EnvironmentId } from "@renaissancemind/contracts";
import { refreshUsageLimits } from "@renaissancemind/client-runtime/state/usage";
import {
  collectUsageLimitCards,
  type LimitPresentations,
} from "@renaissancemind/shared/usageLimits";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { environmentIdsKey } from "../../state/environmentAtomList";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { UsageAccountPopover, UsageWindowTrigger } from "../usage/UsageLimitCards";

export function AgentWeeklyUsageGrid({
  presentations,
  now,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
}) {
  const gt = useGT();
  const popupAnchor = useRef<HTMLElement>(null);
  const [activeAccount, setActiveAccount] = useState<string | null>(null);
  const rows = collectUsageLimitCards(presentations, now).flatMap((card) => {
    const window = card.windows.find((candidate) => candidate.kind === "weekly");
    return window === undefined ? [] : [{ card, window }];
  });
  if (rows.length === 0) return null;

  return (
    <section
      ref={popupAnchor}
      aria-label={gt("Usage limits")}
      className={cn(
        "mb-2 grid max-h-[25dvh] gap-x-3 gap-y-2 overflow-y-auto px-2",
        rows.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
      )}
    >
      {rows.map(({ card, window }) => (
        <UsageAccountPopover
          key={card.account.key}
          card={card}
          now={now}
          anchor={popupAnchor}
          activeAccount={activeAccount}
          onActiveAccountChange={setActiveAccount}
        >
          <UsageWindowTrigger card={card} window={window} now={now} sidebar />
        </UsageAccountPopover>
      ))}
    </section>
  );
}

export function SidebarWeeklyUsage({
  environmentIds,
}: {
  readonly environmentIds: readonly EnvironmentId[];
}) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const selectedIds = new Set(environmentIds);
  const selected = new Map([...presentations].filter(([id]) => selectedIds.has(id)));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const nowMinute = useNowMinute();
  const refresh = useEffectEvent(() => {
    for (const environmentId of environmentIds) {
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: {} }),
        true,
      );
    }
  });
  const environmentsKey = environmentIdsKey(environmentIds);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- refreshes quotas when the sidebar connects to a different set of environments
  useEffect(() => {
    if (environmentsKey) refresh();
  }, [environmentsKey]);
  if (environmentIds.length === 0) return null;
  return (
    <div className="mx-2 mt-1">
      <AgentWeeklyUsageGrid presentations={selected} now={Date.parse(`${nowMinute}:00.000Z`)} />
    </div>
  );
}
