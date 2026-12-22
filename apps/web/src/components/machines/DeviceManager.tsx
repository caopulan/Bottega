import { useAtomValue, RegistryContext } from "@effect/atom-react";
import { useGT, useMessages } from "gt-react";
import { Atom } from "effect/reactivity";
import { useContext, useState, useSyncExternalStore } from "react";
import {
  ActivityIcon,
  ArrowDownWideNarrowIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EllipsisIcon,
  GaugeIcon,
  InboxIcon,
  MonitorIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  Settings2Icon,
  UnplugIcon,
} from "lucide-react";
import {
  deviceInfo,
  deviceReason,
  deviceSortLabels,
  deviceSorts,
  deviceState,
  deviceTotals,
  deviceText,
  disableDeviceMessage,
  orderDeviceCards,
  powerInfo,
  type DeviceCard,
  type DeviceMetric,
  type DeviceSort,
} from "@renaissancemind/client-runtime/state/device-manager";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { isDesktopLocalConnectionTarget } from "../../connection/desktopLocal";
import { requestConfirmDialog } from "../../confirmDialog";
import { environmentCatalog } from "../../connection/catalog";
import { deviceManager } from "../../state/deviceManager";
import { serverEnvironment } from "../../state/server";
import { useSetEnvironmentPinned } from "../../hooks/useEnvironmentPin";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn } from "../../lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { useCloseAppModal } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuTrigger, MenuPopup } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { AddEnvironmentDialog } from "../settings/AddEnvironmentDialog";
import { EnvironmentRoutesList } from "../settings/EnvironmentRoutesList";
import { SessionPermissions } from "../settings/SessionPermissions";
import {
  ConnectionDiagnosisPanel,
  useConnectionDiagnosis,
} from "../settings/ConnectionDiagnosisDetails";
import { MachineAvatar, MachineDot } from "./DeviceStrip";
import { DeviceReadings, ResourceDetail } from "./DeviceCharts";

const hiddenCards = Atom.make<readonly DeviceCard[]>([]);

function subscribeVisibility(change: () => void) {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
}
function visible() {
  return document.visibilityState !== "hidden";
}

type Detail = { id: EnvironmentId; view: DeviceMetric | "settings" | "diagnosis" };

export function DeviceManager({ focus }: { focus?: string | undefined }) {
  const m = useMessages();
  return (
    <AppRouteModal label={m(deviceText.title)} fitContent>
      <Dashboard focus={focus} />
    </AppRouteModal>
  );
}

function Dashboard({ focus }: { focus: string | undefined }) {
  const m = useMessages();
  const shown = useSyncExternalStore(subscribeVisibility, visible, () => false);
  const cards = useAtomValue(shown ? deviceManager.cards : hiddenCards);
  const { environments } = useEnvironments();
  const environmentsById = new Map(environments.map((env) => [env.environmentId, env]));
  const [sort, setSort] = useState<DeviceSort>("default");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [add, setAdd] = useState<EnvironmentPresentation | null | false>(false);
  const [error, setError] = useState<string | null>(null);
  const totals = deviceTotals(cards);
  const current = cards.find((d) => d.id === detail?.id);
  const list = current ? [current] : orderDeviceCards(cards, sort);
  const close = useCloseAppModal();
  const showThreads = (id: EnvironmentId) => {
    useUiStateStore.setState({
      sidebarExcludedEnvironmentIds: cards.filter((d) => d.id !== id).map((d) => d.id),
    });
    void close();
  };
  const title = current ? current.label : m(deviceText.title);
  return (
    <div className="@container flex min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b py-2 ps-4 pe-2">
        {current ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={m(deviceText.title)}
            onClick={() => setDetail(null)}
          >
            <ChevronLeftIcon />
          </Button>
        ) : null}
        <h1 className="min-w-0 truncate text-base font-semibold">{title}</h1>
        {!current && cards.length ? (
          <div className="order-last flex basis-full flex-wrap items-center gap-3 text-xs text-muted-foreground @2xl:order-none @2xl:basis-auto">
            <span>
              {totals.ready}/{totals.enabled} {m(deviceText.ready)}
            </span>
            <span className="flex items-center gap-1">
              <ActivityIcon className="size-3.5" />
              {totals.working ?? "–"} {m(deviceText.working)}
            </span>
            <span
              className={cn(
                "flex items-center gap-1",
                totals.attention && "text-warning-foreground",
              )}
            >
              <InboxIcon className="size-3.5" />
              {totals.attention ?? "–"} {m(deviceText.attention)}
            </span>
          </div>
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          {!current && cards.length > 1 ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button size="compact" variant="ghost-muted" aria-label={m(deviceText.sort)} />
                }
              >
                <ArrowDownWideNarrowIcon />
                <span className="hidden @md:block">{m(deviceSortLabels[sort])}</span>
              </MenuTrigger>
              <MenuPopup align="end">
                {deviceSorts.map((s) => (
                  <MenuItem key={s} onClick={() => setSort(s)}>
                    {m(deviceSortLabels[s])}
                    {s === sort ? <CheckIcon /> : null}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
          {!current || add !== false ? (
            <AddEnvironmentDialog
              key={add ? add.environmentId : "add"}
              open={add !== false}
              onOpenChange={(open) => {
                setAdd(open ? null : false);
                setError(null);
              }}
              error={error}
              routeTarget={add || null}
              savedEnvironments={environments.filter(
                (e) => e.entry.target._tag !== "PrimaryConnectionTarget",
              )}
              onErrorChange={setError}
            />
          ) : null}
          <AppRouteModalClose />
        </div>
      </header>
      <ScrollArea className="flex min-h-0 flex-auto flex-col" observeContent>
        <div className="space-y-3 p-3 @xl:p-4">
          <div className={cn("grid grid-cols-1 gap-3", list.length > 1 && "@2xl:grid-cols-2")}>
            {list.map((card) => {
              const environment = environmentsById.get(card.id);
              return environment ? (
                <MachineCard
                  key={card.id}
                  card={card}
                  environment={environment}
                  highlight={!current && focus === card.id}
                  view={detail?.id === card.id ? detail.view : null}
                  open={(view) => setDetail({ id: card.id, view })}
                  onAddRoute={() => setAdd(environment)}
                  onThreads={() => showThreads(card.id)}
                />
              ) : null;
            })}
          </div>
          {!cards.length ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              {m(deviceText.unavailable)}
            </p>
          ) : null}
          {!current && cards.some((d) => d.ready) ? (
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <span>{m(deviceText.caption)}</span>
              <span>{m(deviceText.diskNote)}</span>
            </div>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}

function revealDevice(element: HTMLElement | null) {
  element?.scrollIntoView({ block: "nearest" });
}

function MachineCard({
  card,
  environment,
  highlight,
  view,
  open,
  onThreads,
  onAddRoute,
}: {
  card: DeviceCard;
  environment: EnvironmentPresentation;
  highlight: boolean;
  view: Detail["view"] | null;
  open: (view: Detail["view"]) => void;
  onThreads: () => void;
  onAddRoute: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const setPinned = useSetEnvironmentPinned();
  const setEnabled = useAtomCommand(environmentCatalog.setEnabled);
  const retry = useAtomCommand(environmentCatalog.retryNow);
  const registry = useContext(RegistryContext);
  const local = card.primary || isDesktopLocalConnectionTarget(card.presentation.entry.target);
  const { diagnosis } = useConnectionDiagnosis(environment);
  const info = deviceInfo(card, m);
  const state = deviceState(card, m);
  const power = useAtomValue(
    deviceManager.power(
      view && view !== "settings" && view !== "diagnosis" && card.ready ? card.id : null,
    ),
  );
  const toggle = async () => {
    if (
      card.enabled &&
      !(await requestConfirmDialog(disableDeviceMessage(card, m), { variant: "destructive" }))
    )
      return;
    await setEnabled({ environmentId: card.id, enabled: !card.enabled });
  };
  const retryConnection = () => void retry(card.id);
  const sample = () =>
    registry.refresh(serverEnvironment.liveHostResources({ environmentId: card.id, input: {} }));
  const details = () => open("cpu");
  const diagnostic = view === "diagnosis" && diagnosis;
  const needsRetry =
    state.canRetry ||
    (card.presentation.connection.phase === "reconnecting" &&
      !card.presentation.connection.awaitingApproval);
  const subtitle = [
    info.subtitle,
    ...(view ? [info.version && "Bottega " + info.version, ...powerInfo(power, m)] : []),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      data-device-card={card.id}
      ref={highlight ? revealDevice : undefined}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border bg-card text-card-foreground",
        highlight && "border-primary/60 ring-2 ring-primary/10",
      )}
    >
      <div className="flex items-center gap-2 pt-3 ps-4 pe-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={details}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground/5 text-sm font-semibold">
            <MachineAvatar device={card} />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-sm font-semibold">
              <span className="truncate">{card.label}</span>
              {card.pinned ? <PinIcon className="size-3 shrink-0" /> : null}
            </span>
            <span className={cn("block text-xs text-muted-foreground", !view && "truncate")}>
              {subtitle}
            </span>
          </span>
        </button>
        <span className="flex max-w-1/3 items-center gap-1.5 text-xs">
          <MachineDot device={card} />
          {state.label}
        </span>
        <Menu>
          <MenuTrigger
            render={
              <Button size="icon-sm" variant="ghost-muted" aria-label={m(deviceText.manage)} />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={details}>
              <GaugeIcon />
              {m(deviceText.details)}
            </MenuItem>
            {!local ? (
              <MenuItem onClick={() => setPinned(card.id, !card.pinned)}>
                {card.pinned ? <PinOffIcon /> : <PinIcon />}
                {m(card.pinned ? deviceText.unpin : deviceText.pin)}
              </MenuItem>
            ) : null}
            <MenuItem onClick={() => open("settings")}>
              <Settings2Icon />
              {m(deviceText.settings)}
            </MenuItem>
            {diagnosis ? (
              <MenuItem onClick={() => open("diagnosis")}>
                <ActivityIcon />
                {m(deviceText.network)}
              </MenuItem>
            ) : null}
            {!local && card.presentation.connection.phase !== "unsupported" ? (
              <MenuItem
                variant={card.enabled ? "destructive" : "default"}
                onClick={() => void toggle()}
              >
                <UnplugIcon />
                {m(card.enabled ? deviceText.disable : deviceText.enable)}
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      </div>
      {view === "settings" ? (
        <div className="px-4 pb-3">
          {!card.primary ? (
            <EnvironmentRoutesList environment={environment} onAddRoute={onAddRoute} />
          ) : null}
          <SessionPermissions
            environmentId={card.id}
            connected={card.presentation.connection.phase === "connected"}
            routeContext={!card.primary}
          />
        </div>
      ) : diagnostic ? (
        <div className="p-4">
          <ConnectionDiagnosisPanel
            hostLabel={card.label}
            diagnosis={diagnostic}
            onRetry={retryConnection}
            onAddRoute={card.primary ? null : onAddRoute}
          />
        </div>
      ) : !card.ready ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center text-sm">
          <MonitorIcon className="size-6 text-muted-foreground" />
          <p className="max-w-full wrap-anywhere">{diagnosis?.headline ?? deviceReason(card, m)}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {diagnosis ? (
              <Button variant="ghost" size="compact" onClick={() => open("diagnosis")}>
                {m(deviceText.network)}
              </Button>
            ) : null}
            {!card.enabled && !local ? (
              <Button size="compact" onClick={() => void toggle()}>
                {m(deviceText.enable)}
              </Button>
            ) : needsRetry ? (
              <Button variant="outline" size="compact" onClick={retryConnection}>
                <RefreshCwIcon />
                {m(deviceText.retry)}
              </Button>
            ) : null}
          </div>
        </div>
      ) : !card.sample ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-sm text-muted-foreground">
          {card.status === "waiting" ? (
            m(deviceText.sampling)
          ) : (
            <>
              {gt("Machine load unavailable")}
              <Button size="compact" variant="outline" onClick={sample}>
                {m(deviceText.retry)}
              </Button>
            </>
          )}
        </div>
      ) : view ? (
        <ResourceDetail card={card} metric={view === "diagnosis" ? "cpu" : view} onSelect={open} />
      ) : (
        <DeviceReadings card={card} onSelect={open} />
      )}
      {card.counts ? (
        <button
          type="button"
          className="mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t py-3 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={onThreads}
        >
          <span className="flex items-center gap-1">
            <ActivityIcon className="size-3.5 text-info" />
            {m(deviceText.working)} <b>{card.counts.working}</b>
          </span>
          <span
            className={cn(
              "flex items-center gap-1",
              card.counts.attention && "text-warning-foreground",
            )}
          >
            <InboxIcon className="size-3.5" />
            {m(deviceText.attention)} <b>{card.counts.attention}</b>
          </span>
          <span className="ms-auto flex items-center gap-1">
            {m(deviceText.threads)}
            <ChevronRightIcon className="size-3.5" />
          </span>
        </button>
      ) : null}
    </section>
  );
}
