import type { SidebarStatusRingMode } from "@renaissancemind/contracts/settings";
import {
  SIDEBAR_STATUS_GROUP_PRIORITY,
  type SidebarStatusGroupKind,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import type { StackHeaderMenuIOS } from "react-native-screens";
import type { NativeWorkspaceRailItem } from "../../../native/workspace-rail-status-context";

export interface RailStatusGroup {
  readonly kind: SidebarStatusGroupKind;
  readonly label: string;
  readonly items: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly subtitle?: string;
    readonly onPress: () => void;
  }>;
}

const lightColors = {
  working: "#0284c7",
  waiting: "#71717a",
  attention: "#b45309",
  failed: "#dc2626",
  done: "#047857",
};
const darkColors = {
  working: "#38bdf8",
  waiting: "#a1a1aa",
  attention: "#fbbf24",
  failed: "#f87171",
  done: "#34d399",
};

function ringSymbol(count: number) {
  return count <= 50 ? `${count}.circle` : "number.circle";
}

/** Native menu items give way to the existing high/standard-priority function keys. */
export function buildWorkspaceRailStatusItems(input: {
  readonly groups: ReadonlyArray<RailStatusGroup>;
  readonly dark: boolean;
  readonly emptyLabel: string;
  readonly maxSeparate: number;
  readonly mode?: SidebarStatusRingMode;
  readonly showEmpty?: boolean;
}): NativeWorkspaceRailItem[] {
  const mode = input.mode ?? "auto";
  const showEmpty = input.showEmpty ?? true;
  if (mode === "hidden") return [];
  const colors = input.dark ? darkColors : lightColors;
  const menuFor = (group: RailStatusGroup, id: string): StackHeaderMenuIOS => ({
    type: "menu",
    id,
    title: `${group.label} (${group.items.length})`,
    children: group.items.map((item) => ({
      id: `${id}:${item.id}`,
      type: "menuItem",
      itemType: "action",
      title: item.title,
      subtitle: item.subtitle,
      onPress: item.onPress,
    })),
  });
  const button = (
    id: string,
    count: number,
    label: string,
    kind: SidebarStatusGroupKind | undefined,
    menu: StackHeaderMenuIOS | undefined,
  ): NativeWorkspaceRailItem => ({
    type: "item",
    id,
    identifier: id,
    title: count > 50 ? `${count} · ${label}` : label,
    icon: { type: "sfSymbol", name: ringSymbol(count) },
    tintColor: kind ? colors[kind] : input.dark ? "#a1a1aa" : "#71717a",
    axisBehavior: "verticalPreferred",
    visibilityPriority: "low",
    menu,
    disabled: menu === undefined,
  });
  if (input.groups.length === 0)
    return showEmpty
      ? [button("workspace-status-empty", 0, input.emptyLabel, undefined, undefined)]
      : [];
  const expandSeparate =
    mode === "expanded" ||
    (mode === "auto" && input.groups.length <= Math.max(1, input.maxSeparate));
  if (expandSeparate)
    return input.groups.map((group) =>
      button(
        `workspace-status-${group.kind}`,
        group.items.length,
        `${group.label}, ${group.items.length}`,
        group.kind,
        menuFor(group, `workspace-status-menu-${group.kind}`),
      ),
    );
  const count = input.groups.reduce((sum, group) => sum + group.items.length, 0);
  const summary = input.groups.map((group) => `${group.label}, ${group.items.length}`).join(", ");
  const kind = SIDEBAR_STATUS_GROUP_PRIORITY.find((kind) =>
    input.groups.some((group) => group.kind === kind),
  );
  return [
    button("workspace-status-summary", count, summary, kind, {
      type: "menu",
      id: "workspace-status-menu-summary",
      title: summary,
      children: input.groups.map((group) =>
        menuFor(group, `workspace-status-submenu-${group.kind}`),
      ),
    }),
  ];
}
