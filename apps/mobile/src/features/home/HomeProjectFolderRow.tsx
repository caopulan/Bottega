import { msg, useGT, useMessages } from "gt-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { SessionHistoryActions } from "./SessionHistoryActions";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { ProjectEnvironmentAvatarOverlay } from "../../components/EnvironmentAvatar";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import type {
  HomeProjectFolderListItem,
  HomeProjectFolderStatus,
  HomeProjectHistoryListItem,
} from "./homeProjectFolders";

const STATUS_DOT_CLASS_NAME = {
  attention: "bg-warning-foreground",
  failed: "bg-danger-foreground",
  unread: "bg-adaptive-emerald-600-400",
  working: "bg-adaptive-sky-600-400",
} as const satisfies Record<HomeProjectFolderStatus, string>;

const STATUS_LABEL = {
  attention: msg("Needs you"),
  failed: msg("Failed", { $context: "project status" }),
  unread: msg("Done", { $context: "project status" }),
  working: msg("Working", { $context: "project status" }),
} as const satisfies Record<HomeProjectFolderStatus, string>;

export function HomeProjectFolderIcon({ item }: { readonly item: HomeProjectFolderListItem }) {
  const { project } = item;
  return (
    <ProjectEnvironmentAvatarOverlay
      environmentIds={project.projectRefs.map((ref) => ref.environmentId)}
    >
      <ProjectFavicon
        environmentId={project.representative.environmentId}
        faviconPath={project.representative.faviconPath}
        open={!item.collapsed}
        projectIcon={project.representative.projectIcon}
        projectTitle={project.title}
        size={16}
        workspaceRoot={project.representative.workspaceRoot}
      />
    </ProjectEnvironmentAvatarOverlay>
  );
}

export const HomeProjectFolderRow = memo(function HomeProjectFolderRow(props: {
  readonly item: HomeProjectFolderListItem;
  readonly pane?: "screen" | "sidebar";
  readonly onToggle: (projectKey: string) => void;
  readonly onNewThread: (project: HomeProjectFolderListItem["project"]) => void;
  readonly canCreateBotChat?: boolean | undefined;
  readonly onNewBotChat?: ((project: HomeProjectFolderListItem["project"]) => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { item } = props;
  const { project, collapsed } = item;
  const sidebar = props.pane === "sidebar";
  const foreground = sidebar ? "text-drawer-foreground" : "text-foreground";
  const muted = sidebar ? "text-drawer-foreground-muted" : "text-foreground-muted";
  const iconTint = sidebar ? "accent-drawer-foreground-muted" : "accent-foreground-muted";
  const statusLabel = item.status === null ? null : m(STATUS_LABEL[item.status]);
  const statusAccessibilityLabel = statusLabel
    ? gt("{project}, {status}", { project: project.title, status: statusLabel })
    : project.title;
  const accessibilityLabel =
    collapsed && item.hiddenCount > 0
      ? gt("{label}, {count, plural, one {{count} hidden thread} other {{count} hidden threads}}", {
          label: statusAccessibilityLabel,
          count: item.hiddenCount,
        })
      : statusAccessibilityLabel;

  return (
    <View className="mt-1">
      <RowPressable
        accessibilityHint={
          collapsed
            ? gt("Expand {project}", { project: project.title })
            : gt("Collapse {project}", { project: project.title })
        }
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        className={cn(
          "min-h-10 flex-row items-center gap-2 rounded-lg py-1",
          sidebar ? "px-2" : "px-3",
        )}
        interactionClassName={sidebar ? "bg-thread-hover" : "bg-row-hover"}
        onPress={() => props.onToggle(project.key)}
        testID="home-project-folder"
      >
        <SymbolView
          name="chevron.down"
          size={12}
          tintColorClassName={iconTint}
          type="monochrome"
          style={{ transform: [{ rotate: collapsed ? "-90deg" : "0deg" }] }}
        />
        <HomeProjectFolderIcon item={item} />
        <Text className={cn("min-w-0 flex-1 text-sm font-t3-medium", foreground)} numberOfLines={1}>
          {project.title}
        </Text>
        {collapsed && item.status !== null ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no"
            className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT_CLASS_NAME[item.status])}
          />
        ) : null}
        {project.pinned ? (
          <SymbolView name="pin" size={12} tintColorClassName={iconTint} type="monochrome" />
        ) : null}
        {collapsed && item.hiddenCount > 0 ? (
          <Text className={cn("min-w-5 text-right text-xs tabular-nums", muted)}>
            {item.hiddenCount}
          </Text>
        ) : null}
        {props.canCreateBotChat && props.onNewBotChat ? (
          <Menu
            accessibilityLabel={gt("New session in {project}", { project: project.title })}
            actions={[
              {
                id: "thread",
                title: gt("New agent session"),
                image: "square.and.pencil",
              },
              {
                id: "bot",
                title: gt("New bot session"),
                image: "bubble.left",
              },
            ]}
            onPressAction={({ nativeEvent }) => {
              if (nativeEvent.event === "thread") props.onNewThread(project);
              else if (nativeEvent.event === "bot") props.onNewBotChat?.(project);
            }}
          >
            <Pressable
              accessibilityLabel={gt("New session in {project}", { project: project.title })}
              accessibilityRole="button"
              className="-my-2 size-9 items-center justify-center rounded-full active:opacity-60"
              hitSlop={4}
            >
              <SymbolView name="plus" size={15} tintColorClassName={iconTint} type="monochrome" />
            </Pressable>
          </Menu>
        ) : (
          <Pressable
            accessibilityLabel={gt("New thread in {project}", { project: project.title })}
            accessibilityRole="button"
            className="-my-2 size-9 items-center justify-center rounded-full active:opacity-60"
            hitSlop={4}
            onPress={() => props.onNewThread(project)}
          >
            <SymbolView
              name="square.and.pencil"
              size={15}
              tintColorClassName={iconTint}
              type="monochrome"
            />
          </Pressable>
        )}
      </RowPressable>
    </View>
  );
});

export function HomeProjectHistoryRow(props: {
  readonly item: HomeProjectHistoryListItem;
  readonly onShowMore: (key: string) => void;
  readonly onCollapse: (key: string) => void;
  readonly sidebar?: boolean;
}) {
  const { item } = props;
  return (
    <SessionHistoryActions
      sidebar={props.sidebar}
      onShowMore={item.hiddenCount > 0 ? () => props.onShowMore(item.projectKey) : undefined}
      onCollapse={item.expanded ? () => props.onCollapse(item.projectKey) : undefined}
    />
  );
}
