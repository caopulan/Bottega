import { useAtomValue } from "@effect/atom-react";
import { environmentThreadShells } from "../../../state/threads";
import { useProjects } from "../../../state/entities";
import { useThreadListNow } from "../../threads/use-thread-list-now";
import { useSelectWorkspaceDetail } from "./useSelectWorkspaceDetail";
import {
  buildSidebarStatusGroups,
  filterSidebarStatusGroups,
  SIDEBAR_STATUS_GROUP_PRIORITY,
  type SidebarStatusGroupKind,
  type SidebarStatusGroup,
  type SidebarStatusSessionItem,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { msg, useGT, useMessages } from "gt-react-native";
import { useMemo } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText as Text } from "../../../components/ui/AppText";
import { Menu } from "../../../components/ui/Menu";
import { cn } from "../../../lib/cn";
import { SidebarSessionFrame } from "../../threads/SidebarSessionFrame";
import { useStatusRingPreferences } from "./status-ring-preferences";

export const WORKSPACE_STATUS_META = {
  working: {
    label: msg("Working", { $context: "thread status" }),
    frame: "working",
    text: "text-adaptive-sky-600-400",
  },
  waiting: {
    label: msg("Waiting", { $context: "thread status" }),
    frame: "waiting",
    text: "text-foreground-muted",
  },
  attention: { label: msg("Needs attention"), frame: "approval", text: "text-warning-foreground" },
  failed: {
    label: msg("Failed", { $context: "thread status" }),
    frame: "failed",
    text: "text-danger-foreground",
  },
  done: {
    label: msg("Done", { $context: "thread status, turn finished" }),
    frame: "done",
    text: "text-adaptive-emerald-700-300",
  },
} as const satisfies Record<
  SidebarStatusGroupKind,
  { label: string; frame: "working" | "waiting" | "approval" | "failed" | "done"; text: string }
>;

export function useWorkspaceStatusGroups() {
  const threads = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const delegatedUnderParent = useAtomValue(environmentThreadShells.delegatedUnderParentAtom);
  const projects = useProjects();
  const now = useThreadListNow(threads);
  const { groupOverrides } = useStatusRingPreferences();
  const projectByKey = useMemo(
    () => new Map(projects.map((project) => [`${project.environmentId}:${project.id}`, project])),
    [projects],
  );
  return useMemo(
    () =>
      filterSidebarStatusGroups(
        buildSidebarStatusGroups({
          threads,
          delegatedUnderParent,
          localLastVisitedAtById: {},
          projectByKey,
          projectDisplayNameByKey: new Map(),
          now,
        }),
        groupOverrides,
      ),
    [threads, delegatedUnderParent, projectByKey, now, groupOverrides],
  );
}

export function WorkspaceStatusControls(props: {
  readonly statusGroups: ReadonlyArray<SidebarStatusGroup>;
  readonly compact?: boolean;
  readonly direction?: "row" | "column";
  readonly size?: number;
  readonly active?: boolean;
  readonly flow?: boolean;
  readonly showEmpty?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const gt = useGT();
  const m = useMessages();
  const selectDetail = useSelectWorkspaceDetail();
  const size = props.size ?? 30;
  const statusGroups = props.statusGroups;
  if (statusGroups.length === 0) {
    if (!props.showEmpty) return null;
    const emptyLabel = gt("No active sessions");
    return (
      <View style={props.style}>
        <View
          accessible
          accessibilityLabel={emptyLabel}
          style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
        >
          <SidebarSessionFrame kind="waiting" active={false} flow={false} round />
          <Text
            className="font-t3-semibold tabular-nums text-foreground-muted"
            style={{ fontSize: Math.min(13, size * 0.44) }}
          >
            0
          </Text>
        </View>
      </View>
    );
  }
  const select = (id: string) => {
    const item = statusGroups
      .flatMap((group) => group.items)
      .find((candidate) => candidate.threadKey === id);
    if (item)
      selectDetail({
        name: "Thread",
        params: {
          environmentId: String(item.thread.environmentId),
          threadId: String(item.thread.id),
        },
      });
  };
  const action = (item: SidebarStatusSessionItem) => ({
    id: item.threadKey,
    title: item.thread.title,
    subtitle: item.projectDisplayName ?? undefined,
  });
  const count = statusGroups.reduce((sum, group) => sum + group.items.length, 0);
  const summary = statusGroups
    .map((group) => `${m(WORKSPACE_STATUS_META[group.kind].label)}, ${group.items.length}`)
    .join(", ");
  const renderCounter = (
    meta: (typeof WORKSPACE_STATUS_META)[SidebarStatusGroupKind],
    count: number,
    label: string,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
      hitSlop={3}
    >
      <SidebarSessionFrame
        kind={meta.frame}
        active={props.active !== false}
        flow={props.flow !== false}
        round
      />
      <Text
        className={cn("font-t3-semibold tabular-nums", meta.text)}
        style={{ fontSize: Math.min(13, size * 0.44) }}
      >
        {count}
      </Text>
    </Pressable>
  );
  if (props.compact) {
    const kind =
      SIDEBAR_STATUS_GROUP_PRIORITY.find((kind) =>
        statusGroups.some((group) => group.kind === kind),
      ) ?? "working";
    return (
      <View style={props.style}>
        <Menu
          title={summary}
          accessibilityLabel={summary}
          actions={statusGroups.map((group) => ({
            id: group.kind,
            title: `${m(WORKSPACE_STATUS_META[group.kind].label)} (${group.items.length})`,
            subactions: group.items.map(action),
          }))}
          onPressAction={({ nativeEvent }) => select(nativeEvent.event)}
        >
          {renderCounter(WORKSPACE_STATUS_META[kind], count, summary)}
        </Menu>
      </View>
    );
  }
  return (
    <View
      style={[
        { flexDirection: props.direction ?? "row", alignItems: "center", gap: 4 },
        props.style,
      ]}
    >
      {statusGroups.map((group) => {
        const meta = WORKSPACE_STATUS_META[group.kind];
        const title = m(meta.label);
        const label = `${title}, ${group.items.length}`;
        return (
          <Menu
            key={group.kind}
            title={title}
            accessibilityLabel={label}
            actions={group.items.map(action)}
            onPressAction={({ nativeEvent }) => select(nativeEvent.event)}
          >
            {renderCounter(meta, group.items.length, label)}
          </Menu>
        );
      })}
    </View>
  );
}
