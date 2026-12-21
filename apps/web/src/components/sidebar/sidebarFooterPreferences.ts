import type { ClientSettings } from "@renaissancemind/contracts";
import { msg } from "gt-react";

// Ids are stored in client settings, so never rename one.
export const SIDEBAR_FOOTER_ITEMS = [
  { id: "pullRequests", label: msg("Pull requests"), defaultVisible: true },
  {
    id: "issues",
    label: msg("Issues", { $context: "sidebar link to the list of issues" }),
    defaultVisible: true,
  },
  { id: "usage", label: msg("Usage"), defaultVisible: true },
] as const;

export type SidebarFooterItem = (typeof SIDEBAR_FOOTER_ITEMS)[number];
export type SidebarFooterItemId = SidebarFooterItem["id"];
export type SidebarFooterVisibility = Readonly<Record<SidebarFooterItemId, boolean>>;

const DEFAULT_SIDEBAR_FOOTER_ORDER: readonly SidebarFooterItemId[] = SIDEBAR_FOOTER_ITEMS.map(
  (item) => item.id,
);

function isSidebarFooterItemId(value: unknown): value is SidebarFooterItemId {
  return DEFAULT_SIDEBAR_FOOTER_ORDER.some((id) => id === value);
}

export function resolveSidebarFooterOrder(
  saved?: readonly unknown[],
): readonly SidebarFooterItemId[] {
  if (!saved?.length) return DEFAULT_SIDEBAR_FOOTER_ORDER;
  return [...new Set([...saved.filter(isSidebarFooterItemId), ...DEFAULT_SIDEBAR_FOOTER_ORDER])];
}

export function moveSidebarFooterItem(
  saved: readonly unknown[] | undefined,
  id: SidebarFooterItemId,
  position: number,
): SidebarFooterItemId[] {
  const order = [...resolveSidebarFooterOrder(saved)];
  const from = order.indexOf(id);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(order.length - 1, position));
  order.splice(from, 1);
  order.splice(to, 0, id);
  return isDefaultSidebarFooterOrder(order) ? [] : order;
}

export function isDefaultSidebarFooterOrder(order: readonly SidebarFooterItemId[]): boolean {
  return (
    order.length === DEFAULT_SIDEBAR_FOOTER_ORDER.length &&
    order.every((id, index) => id === DEFAULT_SIDEBAR_FOOTER_ORDER[index])
  );
}

export function resolveSidebarFooterVisibility(
  settings: Pick<ClientSettings, "sidebarFooterItems">,
): SidebarFooterVisibility {
  return Object.fromEntries(
    SIDEBAR_FOOTER_ITEMS.map((item) => [
      item.id,
      settings.sidebarFooterItems[item.id] ?? item.defaultVisible,
    ]),
  ) as SidebarFooterVisibility;
}

/** Stores only choices that differ from the default so new buttons appear automatically. */
export function setSidebarFooterItem(
  settings: Pick<ClientSettings, "sidebarFooterItems">,
  itemId: SidebarFooterItemId,
  visible: boolean,
): ClientSettings["sidebarFooterItems"] {
  const item = SIDEBAR_FOOTER_ITEMS.find((candidate) => candidate.id === itemId);
  if (!item) return settings.sidebarFooterItems;
  const { [itemId]: _previous, ...rest } = settings.sidebarFooterItems;
  return visible === item.defaultVisible ? rest : { ...rest, [itemId]: visible };
}

export function isDefaultSidebarFooterSettings(
  settings: Pick<ClientSettings, "sidebarFooterItems" | "sidebarFooterOrder">,
): boolean {
  const visibility = resolveSidebarFooterVisibility(settings);
  const order = resolveSidebarFooterOrder(settings.sidebarFooterOrder);
  return (
    isDefaultSidebarFooterOrder(order) &&
    SIDEBAR_FOOTER_ITEMS.every((item) => visibility[item.id] === item.defaultVisible)
  );
}

export const RESET_SIDEBAR_FOOTER_SETTINGS = {
  sidebarFooterItems: {},
  sidebarFooterOrder: [],
} satisfies Partial<ClientSettings>;
