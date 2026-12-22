import { normalizeProviderAccentColor } from "@renaissancemind/client-runtime/state/provider-instance-display";
import {
  CHATGPT_USAGE_URL,
  collectUsageLimitCards,
  formatCreditAmount,
  type LimitPresentations,
  type UsageLimitCard,
  paceRemainingPercent,
  parseCreditBalance,
  remainingPercent,
  type ResetCreditChoice,
} from "@renaissancemind/shared/usageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  formatCreditBalance,
  formatResetsIn,
  resetCreditChoices,
  usageWindowDetails,
} from "@renaissancemind/shared/usageLimitsCopy";
import { T, useGT, useMessages } from "gt-react";
import { AlertTriangleIcon, ExternalLinkIcon, GaugeIcon, TicketIcon } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useState,
} from "react";

import { ensureLocalApi } from "../../localApi";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useEnvironmentMachines } from "../../state/environments";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { EnvironmentMachineBadge } from "../EnvironmentMachineBadge";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ResetCreditDialog, barColor, usePaceMark, useResetCredit } from "./UsageLimits";

type AccountWindow = UsageLimitCard["windows"][number];

function AccountIcon({
  card,
  small = false,
}: {
  readonly card: UsageLimitCard;
  readonly small?: boolean;
}) {
  if (card.account.driver === "http")
    return <GaugeIcon aria-hidden className={small ? "size-3.5" : "size-4"} />;
  return (
    <ProviderInstanceIcon
      driverKind={card.account.driver}
      displayName={card.label}
      accentColor={card.account.accentColor}
      acpRegistryIconUrl={card.account.iconUrl}
      className={cn("z-auto", small ? "size-3.5" : "size-5")}
      iconClassName={small ? "size-3.5" : "size-4"}
    />
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground tabular-nums">{children}</span>
    </div>
  );
}

function UsageLimitAccountDetails({
  card,
  window,
  now,
  redeem,
  onRedeem,
}: {
  readonly card: UsageLimitCard;
  readonly window: AccountWindow;
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit>;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const { account } = card;
  const machines = useEnvironmentMachines();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const creditBalance =
    account.driver === "codex" ? parseCreditBalance(account.limits.credits) : null;
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0 ? (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {account.environments.map((environment) => (
          <EnvironmentMachineBadge
            key={environment.environmentId}
            label={environment.label}
            machine={machines.get(environment.environmentId) ?? "server"}
            className="size-4"
          />
        ))}
      </span>
    ) : (
      account.sourceLabel
    );
  const choices =
    account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountIcon card={card} />
          <span className="truncate">{card.label}</span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt("Toggle account email visibility")}
            revealTooltip={gt("Click to reveal email")}
            hideTooltip={gt("Click to hide email")}
            className="w-fit"
          />
        ) : null}
      </div>
      {account.plan || where ? (
        <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
          {account.plan ? (
            <Row label={gt("Plan", { $context: "subscription plan" })}>{account.plan}</Row>
          ) : null}
          {where ? (
            <Row
              label={
                account.environments.length > 0
                  ? gt("Signed in")
                  : gt("Via", { $context: "signed in through a source" })
              }
            >
              {where}
            </Row>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row label={gt("Left", { $context: "remaining usage" })}>{remaining}%</Row>
        {creditBalance ? (
          <Row label={gt("Credits", { $context: "remaining Codex credits balance" })}>
            {creditBalance.kind === "unlimited"
              ? gt("Unlimited", { $context: "unlimited Codex credit balance" })
              : formatCreditAmount(creditBalance.amount)}
          </Row>
        ) : null}
        {window.resetsAt ? (
          <Row label={gt("Resets", { $context: "when the usage window resets" })}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt("Even pace")}>{gt("{timeLeft}% left by now", { timeLeft })}</Row>
        ) : null}
        {window.resetsAt && Date.parse(window.resetsAt) > now && window.refillPercent > 0 ? (
          <Row label={gt("Restores", { $context: "quota restored at reset" })}>
            +{Math.round(window.refillPercent)}%
          </Row>
        ) : null}
      </div>
      {account.driver === "cursor" ? (
        <p className="text-muted-foreground">
          {usageWindowDetails(account.driver, window, m).description}
        </p>
      ) : null}
      {choices.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt("Using…") : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function UsageAccountPopover({
  card,
  now,
  activeAccount,
  onActiveAccountChange,
  anchor,
  children,
}: {
  readonly card: UsageLimitCard;
  readonly now: number;
  readonly activeAccount: string | null;
  readonly onActiveAccountChange: Dispatch<SetStateAction<string | null>>;
  readonly anchor?: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  const redeem = useResetCredit(card.account.redeem?.environmentId ?? null);
  const gt = useGT();
  const key = card.account.key;
  return (
    <>
      <Popover<string>
        open={activeAccount === key}
        onOpenChange={(open) =>
          onActiveAccountChange((current) => (open ? key : current === key ? null : current))
        }
      >
        {({ payload }) => {
          const window = card.windows.find((w) => `${w.kind}:${w.id}` === payload);
          return (
            <>
              {children}
              {window ? (
                <PopoverPopup
                  anchor={anchor}
                  side={anchor ? "bottom" : "top"}
                  align={anchor ? "start" : "center"}
                  sideOffset={6}
                >
                  <UsageLimitAccountDetails
                    card={card}
                    window={window}
                    now={now}
                    redeem={redeem}
                    onRedeem={(choice) => {
                      onActiveAccountChange(null);
                      redeem.confirm(choice);
                    }}
                  />
                </PopoverPopup>
              ) : null}
            </>
          );
        }}
      </Popover>
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {redeem.busy || redeem.status ? (
        <span role="status" className="text-xs text-muted-foreground">
          {redeem.busy ? gt("Using reset credit…") : redeem.status}
        </span>
      ) : null}
    </>
  );
}

export function UsageWindowTrigger({
  card,
  window,
  now,
  sidebar = false,
}: {
  readonly card: UsageLimitCard;
  readonly window: AccountWindow;
  readonly now: number;
  readonly sidebar?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const creditBalance =
    card.account.driver === "codex" ? parseCreditBalance(card.account.limits.credits) : null;
  const sidebarCredits =
    sidebar && window.kind === "weekly" && remaining === 0 ? creditBalance : null;
  const sidebarCreditsLabel = sidebarCredits
    ? formatCreditBalance(sidebarCredits, m, "compact")
    : null;
  const [barRef, paceMark] = usePaceMark(paceRemainingPercent(window, now));
  const color =
    normalizeProviderAccentColor(card.account.accentColor) ?? barColor(card.account.driver);
  const reset = formatResetsIn(window, now, m, "refill");
  const label = usageWindowDetails(card.account.driver, window, m).label;
  const balance = sidebarCredits
    ? sidebarCredits.kind === "unlimited"
      ? gt("Unlimited credits")
      : gt("{credits} left", { credits: formatCreditBalance(sidebarCredits, m, "full") })
    : gt("{remaining}% left", { remaining });
  const meter = (
    <span ref={barRef} aria-hidden className="relative block h-1 min-w-0 rounded-full">
      <span
        className={cn(
          "absolute inset-0 rounded-full",
          sidebar ? "bg-sidebar-foreground/15" : "bg-foreground/10",
        )}
        style={paceMark?.gap}
      >
        <span
          data-slot="quota-fill"
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${remaining}%`, backgroundColor: color }}
        />
      </span>
      {paceMark ? (
        <span
          data-slot="quota-pace"
          className="absolute -inset-y-0.5 w-px -translate-x-1/2 bg-foreground/75"
          style={paceMark.tick}
        />
      ) : null}
    </span>
  );
  return (
    <PopoverTrigger
      openOnHover
      payload={`${window.kind}:${window.id}`}
      render={
        <button
          type="button"
          aria-label={gt("{label}: {value}", {
            label: sidebar ? card.label : label,
            value: balance,
          })}
          className={cn(
            "block w-full min-w-0 cursor-pointer rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            sidebar ? "space-y-0.5" : "space-y-1.5 py-1.5",
          )}
        />
      }
    >
      {sidebar ? (
        <>
          <span className="flex items-center gap-1.5 text-2xs leading-4 font-medium text-sidebar-foreground">
            <AccountIcon card={card} small />
            <span className="truncate">{card.label}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span data-slot="quota-meter" className="min-w-5 flex-1">
              {meter}
            </span>
            <span
              data-slot={sidebarCreditsLabel ? "quota-credits" : "quota-percent"}
              className={cn(
                "whitespace-nowrap text-3xs leading-3 font-medium tabular-nums text-sidebar-foreground/80",
                sidebarCreditsLabel ? "min-w-0 shrink truncate" : "shrink-0",
              )}
            >
              {sidebarCreditsLabel ?? `${remaining}%`}
            </span>
          </span>
        </>
      ) : (
        <>
          <span className="flex min-w-0 items-baseline gap-2 leading-4">
            <span className="min-w-0 flex-1 truncate text-xs text-foreground/80">{label}</span>
            {reset ? (
              <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{reset}</span>
            ) : null}
            <span className="shrink-0 text-xs font-semibold tabular-nums">{balance}</span>
          </span>
          {meter}
        </>
      )}
    </PopoverTrigger>
  );
}

function UsageAccountCard({
  card,
  now,
  activeAccount,
  onActiveAccountChange,
}: Omit<Parameters<typeof UsageAccountPopover>[0], "children" | "anchor">) {
  const { account, label, subtitle, windows } = card;
  const gt = useGT();
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const creditBalance =
    account.driver === "codex" ? parseCreditBalance(account.limits.credits) : null;
  return (
    <section
      aria-label={label}
      className="min-w-0 rounded-xl border border-border/70 bg-card px-3.5 py-3"
    >
      <div className="mb-2 flex min-w-0 items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/65">
          <AccountIcon card={card} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm leading-5 font-semibold break-words text-foreground">{label}</h2>
          {subtitle ? (
            <p className="text-2xs leading-4 break-words text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {credits > 0 ? (
          <span
            className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums"
            aria-label={gt(
              "{count, plural, one {{count} reset credit banked} other {{count} reset credits banked}}",
              { count: credits },
            )}
          >
            <TicketIcon className="size-3.5" aria-hidden />
            {credits}
          </span>
        ) : null}
      </div>
      <UsageAccountPopover
        card={card}
        now={now}
        activeAccount={activeAccount}
        onActiveAccountChange={onActiveAccountChange}
      >
        {windows.map((window) => (
          <UsageWindowTrigger
            key={`${window.kind}:${window.id}`}
            card={card}
            window={window}
            now={now}
          />
        ))}
      </UsageAccountPopover>
      {creditBalance ? (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
          <span>{gt("Credits", { $context: "remaining Codex credits balance" })}</span>
          <span className="font-medium text-foreground">
            {creditBalance.kind === "unlimited"
              ? gt("Unlimited", { $context: "unlimited Codex credit balance" })
              : formatCreditAmount(creditBalance.amount)}
          </span>
        </div>
      ) : null}
      {account.limits.zeroSpendCap ? (
        <span className="text-xs text-muted-foreground">{gt("$0 cap")}</span>
      ) : null}
    </section>
  );
}

export function UsageLimitCards({
  presentations,
  now,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const [activeAccount, setActiveAccount] = useState<string | null>(null);
  const cards = collectUsageLimitCards(presentations, now);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  return (
    <div className="flex flex-col gap-3">
      {cards.length === 0 && notices.length === 0 && externalLinks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
        {cards.map((card) => (
          <UsageAccountCard
            key={card.account.key}
            card={card}
            now={now}
            activeAccount={activeAccount}
            onActiveAccountChange={setActiveAccount}
          />
        ))}
        {externalLinks.map((link) => (
          <section
            key={link.key}
            className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-3"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              {link.url === CHATGPT_USAGE_URL ? (
                <OpenAI className="size-4 shrink-0" aria-hidden />
              ) : null}
              {link.label}
            </h2>
            <p className="text-xs break-words text-muted-foreground">{link.accounts.join(", ")}</p>
            {link.message ? <p className="text-xs text-muted-foreground">{link.message}</p> : null}
            <Button
              variant="ghost-muted"
              size="xs"
              onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
            >
              {gt("Manage usage")}
              <ExternalLinkIcon className="size-3.5" aria-hidden />
            </Button>
          </section>
        ))}
      </div>
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
