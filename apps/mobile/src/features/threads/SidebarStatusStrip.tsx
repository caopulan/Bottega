import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  buildSidebarStatusGroups,
  type SidebarStatusGroupKind,
} from "@t3tools/client-runtime/state/sidebar-status-summary";
import { msg, useMessages } from "gt-react-native";
import { useMemo } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { SidebarSessionFrame } from "./SidebarSessionFrame";

const groups = {
  working: {
    label: msg("Working", { $context: "thread status" }),
    frame: "working",
    text: "text-adaptive-sky-600-400",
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
  { label: string; frame: "working" | "approval" | "failed" | "done"; text: string }
>;

export function SidebarStatusStrip(props: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly projects: ReadonlyArray<EnvironmentProject>;
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly now: string;
  readonly active: boolean;
  readonly sidebar?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const m = useMessages();
  const projectByKey = useMemo(
    () =>
      new Map(props.projects.map((project) => [`${project.environmentId}:${project.id}`, project])),
    [props.projects],
  );
  const statusGroups = useMemo(
    () =>
      buildSidebarStatusGroups({
        threads: props.threads,
        delegatedUnderParent: new Set(),
        localLastVisitedAtById: {},
        projectByKey,
        projectDisplayNameByKey: new Map(),
        now: props.now,
      }),
    [props.threads, projectByKey, props.now],
  );
  if (statusGroups.length === 0) return null;
  const surface = props.sidebar ? "bg-drawer border-drawer-border" : "bg-screen border-border";
  return (
    <View
      style={props.style}
      className={cn("flex-row items-center gap-2 border-t px-3 py-1.5", surface)}
    >
      {statusGroups.map((group) => {
        const meta = groups[group.kind];
        const title = m(meta.label);
        return (
          <Menu
            key={group.kind}
            title={title}
            accessibilityLabel={`${title}, ${group.items.length}`}
            actions={group.items.map((item) => ({
              id: item.threadKey,
              title: item.thread.title,
              subtitle: item.projectDisplayName ?? undefined,
            }))}
            onPressAction={({ nativeEvent }) => {
              const item = group.items.find(
                (candidate) => candidate.threadKey === nativeEvent.event,
              );
              if (item) props.onSelectThread(item.thread);
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${group.items.length}`}
              className="size-9 items-center justify-center"
            >
              <SidebarSessionFrame kind={meta.frame} active={props.active} round />
              <Text className={cn("text-sm font-t3-semibold tabular-nums", meta.text)}>
                {group.items.length}
              </Text>
            </Pressable>
          </Menu>
        );
      })}
    </View>
  );
}
