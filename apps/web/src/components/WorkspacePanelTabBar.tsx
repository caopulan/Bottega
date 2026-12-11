import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { T, useGT } from "gt-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MouseEventHandler,
} from "react";
import type { ContextMenuItem, ResolvedKeybindingsConfig } from "@renaissancemind/contracts";
import { resolveShortcutCommand, type ShortcutMatchContext } from "~/keybindings";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Menu, MenuPopup, MenuTrigger } from "./ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import type { PreviewPanelMode } from "./preview/PreviewPanelShell";

// Closed keepMounted popups must stop blocking shortcuts once their exit transition ends.
export const LAUNCHER_SHORTCUT_BLOCKING_LAYERS = [
  "dialog-popup",
  "alert-dialog-popup",
  "command-dialog-popup",
  "menu-popup",
  "select-popup",
  "popover-popup",
  "combobox-popup",
  "autocomplete-popup",
]
  .map((slot) => `[data-slot="${slot}"]:is([data-open],[data-ending-style])`)
  .join(",");

const TAB_SCROLL_EDGE_TOLERANCE = 1;
const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];

function tabScrollViewport(root: HTMLDivElement | null): HTMLDivElement | null {
  return root?.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]') ?? null;
}

function SortableTabList(props: {
  ids: string[];
  onMove: ((surfaceId: string, toIndex: number) => void) | undefined;
  children: ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const { onMove, ids } = props;
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const toIndex = ids.findIndex((id) => id === over.id);
    if (toIndex >= 0) onMove?.(String(active.id), toIndex);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={TAB_DRAG_MODIFIERS}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
        {props.children}
      </SortableContext>
    </DndContext>
  );
}

// Chromium on Linux only suppresses primary-selection paste when mouseup is cancelled.
function preventTabMiddleButtonDefault(event: ReactMouseEvent) {
  if (event.button !== 1) return;
  event.preventDefault();
}

// Stable handlers and per-tab values let the compiler reuse tabs across parent renders.

export function WorkspacePanelTabButton(props: {
  title: string;
  active: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
  onPointerEnter?: (() => void) | undefined;
  onFocus?: (() => void) | undefined;
  label?: string | undefined;
  tooltip?: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={props.label}
            aria-current={props.active ? "page" : undefined}
            className="cursor-pointer flex min-w-0 items-center before:absolute before:inset-0 before:-z-10 before:rounded-md"
            onPointerEnter={props.onPointerEnter}
            onFocus={props.onFocus}
            onClick={props.onClick}
            onDoubleClick={props.onDoubleClick}
          />
        }
      >
        <span className="truncate">{props.title}</span>
      </TooltipTrigger>
      <TooltipPopup>{props.tooltip ?? props.title}</TooltipPopup>
    </Tooltip>
  );
}

export function WorkspacePanelTab(props: {
  id: string;
  active: boolean;
  dragDisabled: boolean;
  ownsDesktopTitleBar: boolean;
  onClose?: () => void;
  onContextMenu?: MouseEventHandler;
  children: ReactNode;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.id,
    disabled: props.dragDisabled,
  });
  return (
    <div
      data-active-tab={props.active}
      onMouseDown={preventTabMiddleButtonDefault}
      onMouseUp={preventTabMiddleButtonDefault}
      onAuxClick={(event) => {
        if (event.button === 1) {
          event.preventDefault();
          event.stopPropagation();
          props.onClose?.();
        }
      }}
      onContextMenu={props.onContextMenu}
      {...listeners}
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "cursor-pointer group/tab relative isolate flex h-6 max-w-36 shrink-0 items-center gap-0.5 rounded-md pr-2 pl-1.5 text-xs",
        props.ownsDesktopTitleBar && "[-webkit-app-region:no-drag]",
        props.active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        isDragging && "relative z-10",
      )}
    >
      {props.children}
    </div>
  );
}

export function WorkspacePanelTabBar(props: {
  mode: PreviewPanelMode;
  open?: boolean | undefined;
  maximized?: boolean | undefined;
  activeSurfaceId: string | null;
  tabIds: string[];
  onMove?: ((id: string, toIndex: number) => void) | undefined;
  keybindings: ResolvedKeybindingsConfig;
  getShortcutContext: () => ShortcutMatchContext;
  layoutControls?: ReactNode;
  children: ReactNode;
  menuItems?: (closeMenu: () => void) => ReactNode;
  shortcutAction?: (event: KeyboardEvent) => (() => void) | undefined;
}) {
  const gt = useGT();
  const ownsDesktopTitleBar = isElectron && props.mode === "inline";
  const canAddSurface = props.menuItems !== undefined;
  const tabListRef = useRef<HTMLDivElement>(null);
  const addSurfaceTriggerRef = useRef<HTMLButtonElement>(null);
  const [addSurfaceMenuOpen, setAddSurfaceMenuOpen] = useState(false);
  const [tabScrollState, setTabScrollState] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });

  if (props.open === false && addSurfaceMenuOpen) setAddSurfaceMenuOpen(false);

  const addSurfaceMenuBlocked = () =>
    !addSurfaceMenuOpen && document.querySelector(LAUNCHER_SHORTCUT_BLOCKING_LAYERS) !== null;
  const onNewSurfaceKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!canAddSurface || event.defaultPrevented || event.isComposing) return;
    if (
      resolveShortcutCommand(event, props.keybindings, {
        context: { ...props.getShortcutContext(), rightPanelOpen: true },
      }) !== "rightPanel.new"
    )
      return;
    if (addSurfaceMenuBlocked()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      addSurfaceTriggerRef.current?.focus();
      setAddSurfaceMenuOpen(true);
    }
  });
  // Forwarded from a focused browser page. Focusing the trigger here would let ChatView's
  // window-focus handler see a plain button and refocus the composer, closing the menu.
  const onMenuAction = useEffectEvent((action: string) => {
    if (canAddSurface && action === "rightPanel.new" && !addSurfaceMenuBlocked())
      setAddSurfaceMenuOpen(true);
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- subscribes document keydown and the desktop menu action (forwarded from a focused browser page) for the new surface shortcut while the panel is open
  useEffect(() => {
    if (props.open === false || !canAddSurface) return;
    document.addEventListener("keydown", onNewSurfaceKeyDown, true);
    const unsubscribe = window.desktopBridge?.onMenuAction(onMenuAction);
    return () => {
      document.removeEventListener("keydown", onNewSurfaceKeyDown, true);
      unsubscribe?.();
    };
  }, [props.open, canAddSurface]);

  const updateTabScrollState = (viewport: HTMLDivElement) => {
    const hasOverflow = viewport.scrollWidth - viewport.clientWidth > TAB_SCROLL_EDGE_TOLERANCE;
    const canScrollLeft = hasOverflow && viewport.scrollLeft > TAB_SCROLL_EDGE_TOLERANCE;
    const canScrollRight =
      hasOverflow &&
      viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - TAB_SCROLL_EDGE_TOLERANCE;
    setTabScrollState((current) => {
      if (
        current.hasOverflow === hasOverflow &&
        current.canScrollLeft === canScrollLeft &&
        current.canScrollRight === canScrollRight
      ) {
        return current;
      }
      return { hasOverflow, canScrollLeft, canScrollRight };
    });
  };

  const scrollTabs = (direction: -1 | 1) => {
    const viewport = tabScrollViewport(tabListRef.current);
    if (!viewport) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.scrollBy({
      left: direction * Math.max(120, viewport.clientWidth * 0.75),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  const handleAddSurfaceMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const action = props.shortcutAction?.(event.nativeEvent);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    setAddSurfaceMenuOpen(false);
    action();
  };
  // A newly active tab, or tabs that start overflowing, can sit outside the scrolled strip.
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- scrolls the active tab DOM node into view after it changes or the tab strip starts overflowing
  useEffect(() => {
    if (!props.activeSurfaceId || !tabScrollState.hasOverflow) return;
    const activeTab = tabListRef.current?.querySelector<HTMLElement>("[data-active-tab='true']");
    activeTab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.activeSurfaceId, tabScrollState.hasOverflow]);

  const attachTabList = (root: HTMLDivElement | null) => {
    tabListRef.current = root;
    const viewport = tabScrollViewport(root);
    if (!viewport) return;

    const update = () => updateTabScrollState(viewport);
    // Only a vertical mouse wheel is translated. Horizontal input scrolls natively, since
    // consuming it keeps Chromium from starting the gesture scroll that swipe navigation tracks.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      let delta = event.deltaY;
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= viewport.clientWidth;

      const previousScrollLeft = viewport.scrollLeft;
      viewport.scrollLeft += delta;
      if (viewport.scrollLeft === previousScrollLeft) return;
      event.preventDefault();
      update();
    };

    const content = viewport.firstElementChild;
    const stopObserving = observeResize(content ? [viewport, content] : viewport, update);
    viewport.addEventListener("scroll", update, { passive: true });
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    update();

    return () => {
      tabListRef.current = null;
      stopObserving();
      viewport.removeEventListener("scroll", update);
      viewport.removeEventListener("wheel", handleWheel);
    };
  };

  return (
    <div
      className={cn(
        "flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 select-none items-center gap-1 pl-2",
        props.mode === "inline" && !props.layoutControls ? "pr-28" : "pr-3",
        ownsDesktopTitleBar && "drag-region",
        ownsDesktopTitleBar && "wco:pr-(--workspace-native-controls-inset)",
        props.mode === "inline" && props.maximized && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
      data-right-panel-tabbar
    >
      <ScrollArea
        radius="none"
        ref={attachTabList}
        hideScrollbars
        scrollFade
        className={cn(
          "min-w-0 flex-1",
          ownsDesktopTitleBar && tabScrollState.hasOverflow && "[-webkit-app-region:no-drag]",
        )}
        data-right-panel-tab-list
      >
        <div className="flex h-full w-max min-w-full items-center gap-1">
          <SortableTabList ids={props.tabIds} onMove={props.onMove}>
            {props.children}
          </SortableTabList>
          {canAddSurface && props.open !== false ? (
            <Menu open={addSurfaceMenuOpen} onOpenChange={setAddSurfaceMenuOpen}>
              <MenuTrigger
                ref={addSurfaceTriggerRef}
                render={
                  <Button
                    aria-label={gt("Add panel surface")}
                    className="shrink-0"
                    size="icon-xs"
                    variant="ghost-muted"
                  />
                }
              >
                <Plus className="size-3.5" />
              </MenuTrigger>
              <MenuPopup
                align="start"
                side="bottom"
                sideOffset={6}
                onKeyDownCapture={handleAddSurfaceMenuKeyDown}
              >
                {props.menuItems?.(() => setAddSurfaceMenuOpen(false))}
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      </ScrollArea>
      {tabScrollState.hasOverflow ? (
        <div
          className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
          role="group"
          aria-label={gt("Scroll panel tabs")}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex">
                  <Button
                    aria-label={gt("Scroll tabs left")}
                    disabled={!tabScrollState.canScrollLeft}
                    onClick={() => scrollTabs(-1)}
                    size="icon-xs"
                    variant="ghost"
                  >
                    <ChevronLeft />
                  </Button>
                </span>
              }
            />
            <TooltipPopup>
              <T>Scroll tabs left</T>
            </TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex">
                  <Button
                    aria-label={gt("Scroll tabs right")}
                    disabled={!tabScrollState.canScrollRight}
                    onClick={() => scrollTabs(1)}
                    size="icon-xs"
                    variant="ghost"
                  >
                    <ChevronRight />
                  </Button>
                </span>
              }
            />
            <TooltipPopup>
              <T>Scroll tabs right</T>
            </TooltipPopup>
          </Tooltip>
        </div>
      ) : null}
      {props.layoutControls}
      {ownsDesktopTitleBar && !props.layoutControls ? (
        <span aria-hidden className="hidden w-24 shrink-0 wco:block" />
      ) : null}
      {ownsDesktopTitleBar ? (
        <span
          aria-hidden
          className="pointer-events-none fixed top-[var(--workspace-controls-top)] right-[var(--workspace-controls-right)] h-[var(--workspace-topbar-height)] w-28 [-webkit-app-region:no-drag]"
        />
      ) : null}
    </div>
  );
}

export function workspaceTabCloseMenu(
  gt: ReturnType<typeof useGT>,
  index: number,
  count: number,
): ContextMenuItem<"close" | "close-others" | "close-to-right" | "close-all">[] {
  return [
    { id: "close", label: gt("Close") },
    {
      id: "close-others",
      label: gt("Close others"),
      disabled: count <= 1,
    },
    {
      id: "close-to-right",
      label: gt("Close to the right"),
      disabled: index >= count - 1,
    },
    {
      id: "close-all",
      label: gt("Close all"),
      disabled: count === 0,
    },
  ];
}
