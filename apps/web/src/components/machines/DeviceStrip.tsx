import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  deviceState,
  deviceMonogram,
  deviceStrip,
  type Device,
} from "@renaissancemind/client-runtime/state/device-manager";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react";
import { LayoutGridIcon, MonitorIcon, PlusIcon } from "lucide-react";
import { useRef, useState, useEffect } from "react";
import { deviceManager } from "../../state/deviceManager";
import { useUiStateStore } from "../../uiStateStore";
import { cn } from "../../lib/utils";
import { observeResize } from "../../lib/observeResize";
import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../EnvironmentAvatar";
import { WindowsIcon } from "../Icons";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

export function MachineAvatar({ device }: { device: Device }) {
  const avatar = useEnvironmentAvatar(device.id);
  if (avatar) return <EnvironmentAvatarIcon avatar={avatar} className="size-4/5" />;
  return device.presentation.serverConfig?.environment.platform.os === "windows" ? (
    <WindowsIcon className="size-3/5" />
  ) : (
    deviceMonogram(device.label)
  );
}

const colors = {
  live: "bg-success",
  syncing: "bg-info",
  reconnecting: "bg-warning",
  offline: "bg-destructive",
  muted: "bg-muted-foreground",
};
export function MachineDot({ device }: { device: Device }) {
  const m = useMessages();
  return (
    <span
      aria-hidden
      className={cn(
        "block size-1.75 shrink-0 rounded-full ring-1 ring-background",
        colors[deviceState(device, m).tone],
      )}
    />
  );
}

export function DeviceStrip({
  onChange,
  backdrop,
}: {
  onChange: (excluded: ReadonlySet<EnvironmentId>) => void;
  backdrop: boolean;
}) {
  const devices = useAtomValue(deviceManager.devices);
  const enabled = devices.filter((d) => d.enabled);
  const excluded = useUiStateStore((s) => s.sidebarExcludedEnvironmentIds);
  const included = enabled.filter((d) => !excluded.includes(d.id));
  const selected = excluded.length > 0 && included.length === 1 ? included[0]!.id : null;
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const [width, setWidth] = useState(0);
  const compact = width < 30 * (enabled.length + 1);
  const slot = compact ? 25 : 30;
  const { all, visible, hidden } = deviceStrip(enabled, selected, width, slot);
  const [showMenu, setShowMenu] = useState(false);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const blocked = useRef(false);
  const cancel = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- cancel the pending gesture if the sidebar detaches
  useEffect(
    () => () => {
      if (hold.current) clearTimeout(hold.current.timer);
    },
    [],
  );
  const open = (target: EventTarget | null) => {
    cancel();
    blocked.current = true;
    const focus =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-machine]")?.dataset.machine
        : undefined;
    setShowMenu(false);
    void navigate({ to: "/devices", search: focus ? { focus } : {} });
  };
  const filter = (id: EnvironmentId | null) => {
    onChange(
      new Set(
        id === null || selected === id ? [] : devices.filter((d) => d.id !== id).map((d) => d.id),
      ),
    );
  };
  const style = cn(
    "relative inline-flex shrink-0 items-center justify-center rounded-md border [-webkit-app-region:no-drag] text-2xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    compact ? "size-[22px]" : "size-[26px]",
    backdrop ? "bg-background/90 text-foreground" : "bg-muted text-foreground hover:bg-accent",
    "border-transparent aria-pressed:border-primary aria-pressed:text-primary",
  );
  const manage = gt("Manage devices");
  const hint = gt("Hold or right-click to manage devices");
  const overflowIssue = hidden.find((d) => !d.ready);
  return (
    <div
      ref={(element) => {
        if (element)
          return observeResize(element, ([entry]) =>
            setWidth(entry?.contentRect.width ?? element.clientWidth),
          );
      }}
      className="flex min-w-0 flex-1 touch-pan-y items-center gap-0.75 select-none"
      role="group"
      aria-label={manage}
      onPointerDown={(event) => {
        blocked.current = false;
        cancel();
        if (event.button !== 0 || !event.isPrimary) return;
        const { clientX: x, clientY: y, target } = event;
        hold.current = { x, y, timer: setTimeout(() => open(target), 450) };
      }}
      onPointerMove={(e) => {
        const pending = hold.current;
        if (pending && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 8) {
          blocked.current = true;
          cancel();
        }
      }}
      onPointerLeave={cancel}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onClickCapture={(e) => {
        if (blocked.current && e.detail !== 0) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!blocked.current) open(e.target);
      }}
      onKeyDown={(e) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "Enter")) {
          e.preventDefault();
          open(e.target);
        }
      }}
    >
      {!enabled.length ? (
        <button className={style} aria-label={manage} onClick={() => open(null)}>
          <PlusIcon className="size-4" />
        </button>
      ) : null}
      {all && enabled.length > 0 ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                className={style}
                aria-pressed={!excluded.length}
                aria-label={gt("All environments")}
                onClick={() => filter(null)}
              />
            }
          >
            <LayoutGridIcon className="size-3.5" />
          </TooltipTrigger>
          <TooltipPopup>
            {gt("All environments")} · {hint}
          </TooltipPopup>
        </Tooltip>
      ) : null}
      {visible.map((d) => {
        const label = d.label + " · " + deviceState(d, m).label;
        return (
          <Tooltip key={d.id}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  data-machine={d.id}
                  className={style}
                  aria-label={label}
                  aria-pressed={excluded.length > 0 && !excluded.includes(d.id)}
                  onClick={() => filter(d.id)}
                />
              }
            >
              <MachineAvatar device={d} />
              <span className="absolute -right-0.5 -top-0.5">
                <MachineDot device={d} />
              </span>
            </TooltipTrigger>
            <TooltipPopup>
              {label} · {hint}
            </TooltipPopup>
          </Tooltip>
        );
      })}
      {hidden.length > 0 ? (
        <Menu open={showMenu} onOpenChange={setShowMenu}>
          <MenuTrigger
            render={<button type="button" className={style} aria-label={manage} />}
            openOnHover={false}
          >
            +{hidden.length}
            {overflowIssue ? (
              <span className="absolute -top-0.5 -right-0.5">
                <MachineDot device={overflowIssue} />
              </span>
            ) : null}
          </MenuTrigger>
          <MenuPopup align="start">
            <MenuItem onClick={() => open(null)}>
              <MonitorIcon />
              {manage}
            </MenuItem>
            <MenuItem onClick={() => filter(null)}>
              <LayoutGridIcon />
              {gt("All environments")}
            </MenuItem>
            {enabled.map((d) => (
              <MenuItem key={d.id} onClick={() => filter(d.id)}>
                <MachineDot device={d} />
                {d.label}
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      ) : null}
    </div>
  );
}
