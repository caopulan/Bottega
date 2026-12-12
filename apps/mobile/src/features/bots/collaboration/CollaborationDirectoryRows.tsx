import {
  collaborationRoomAvatars,
  collaborationRoomRunning,
  filterCollaborationRooms,
} from "@renaissancemind/client-runtime/collaboration";
import type { CollaborationRoom, EnvironmentId } from "@renaissancemind/contracts";
import { useNavigationState } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { relativeTime } from "../../../lib/time";
import { useProjects } from "../../../state/entities";
import { selectedThreadRowColors } from "../../threads/thread-list-v2-row-appearance";
import { useThreadListV2RowAppearance } from "../../threads/useThreadListV2RowAppearance";
import { Notice, useOpenClawNavigation } from "../openclaw/controls";
import { BotSessionAvatars } from "../BotSessionAvatars";
import { BotHostIcon } from "../BotHostIcon";
import { useMobileAvailableCollaborationAgents, useMobileCollaborationDirectory } from "./shared";
import { donateCollaborationRoomShareSuggestion } from "../../sharing/share-suggestions";

function CompactCollaborationRoomRow({
  env,
  room,
  avatars,
  selected,
  running,
  drawer,
  environmentLabel,
  onPress,
}: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly avatars: ReturnType<typeof collaborationRoomAvatars>;
  readonly selected: boolean;
  readonly running: boolean;
  readonly drawer: boolean;
  readonly environmentLabel?: string | undefined;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { rowAppearance } = useThreadListV2RowAppearance(drawer, selected);
  return (
    <View className="pl-8">
      <RowPressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        className={cn(
          "min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2",
          rowAppearance.className,
          selected && "bg-thread-selected",
        )}
        interactionClassName={rowAppearance.interactionClassName}
        interactionOpacity={rowAppearance.interactionOpacity}
        onPress={onPress}
      >
        <BotSessionAvatars avatars={avatars} />
        <AppText
          numberOfLines={1}
          className={cn(
            "min-w-0 shrink text-sm font-t3-medium",
            selected
              ? selectedThreadRowColors.foregroundClassName
              : rowAppearance.foregroundClassName,
          )}
        >
          {room.title}
        </AppText>
        {environmentLabel ? (
          <BotHostIcon env={env} label={environmentLabel} drawer={drawer} />
        ) : null}
        {(running || room.updatedAt > 0) && (
          <AppText
            className={cn(
              "ml-auto text-xs",
              running
                ? "font-t3-medium text-info-foreground"
                : selected
                  ? selectedThreadRowColors.mutedForegroundClassName
                  : rowAppearance.mutedForegroundClassName,
            )}
          >
            {running
              ? gt("Running")
              : relativeTime(new Date(room.updatedAt).toJSON(), undefined, m)}
          </AppText>
        )}
      </RowPressable>
    </View>
  );
}

export function CollaborationDirectoryRows(props: {
  readonly env: EnvironmentId;
  readonly query?: string | undefined;
  readonly archived?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly drawer?: boolean | undefined;
  readonly environmentLabel?: string | undefined;
}) {
  const {
    env,
    query = "",
    archived = false,
    compact = false,
    drawer = false,
    environmentLabel,
  } = props;
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const projects = useProjects();
  const directory = useMobileCollaborationDirectory(env);
  const agentAvatars = new Map(useMobileAvailableCollaborationAgents(env).map((a) => [a.key, a]));
  const selectedRoomId = useNavigationState((state) => {
    const route = state.routes[state.index];
    if (
      route?.name !== "OpenClawWorkspace" ||
      !route.params ||
      !("view" in route.params) ||
      route.params.view !== "room" ||
      !("environmentId" in route.params) ||
      route.params.environmentId !== env ||
      !("roomId" in route.params) ||
      typeof route.params.roomId !== "string"
    ) {
      return null;
    }
    return route.params.roomId;
  });

  if (!directory.supported) return null;
  if (!directory.data) return compact ? null : <Notice text={directory.error} />;

  const searching = query.trim().length > 0;
  const rooms = filterCollaborationRooms(directory.data.rooms, {
    query,
    archived,
    projectId: searching ? "all" : "none",
  }).filter((room) => searching || room.workerThreadId === null);
  if (rooms.length === 0) return null;
  const shownRooms = compact ? rooms.slice(0, 5) : rooms;

  return (
    <View className="gap-0.5">
      {!compact && (
        <AppText className="pt-1 text-xs font-t3-semibold text-foreground-muted">
          {archived ? gt("Archived bot rooms") : gt("Bot rooms")}
        </AppText>
      )}
      {shownRooms.map((room) => {
        const avatars = collaborationRoomAvatars(room, agentAvatars);
        const project = room.projectId
          ? projects.find(
              (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
            )
          : null;
        const running = collaborationRoomRunning(room);
        const subtitle = [
          room.workerThreadId ? gt("Worker room") : null,
          project?.title ?? null,
          running
            ? gt("Running")
            : gt("{count, plural, one {{count} bot} other {{count} bots}}", {
                count: room.members.length,
              }),
          room.lastMessage,
        ]
          .filter(Boolean)
          .join(" · ");

        const open = () => {
          void donateCollaborationRoomShareSuggestion({
            environmentId: env,
            roomId: room.id,
            title: room.title,
            passive: true,
          }).catch(() => undefined);
          go({ view: "room", roomId: room.id, title: room.title });
        };

        if (!compact) {
          return (
            <ListActionRow
              key={room.id}
              leading={<BotSessionAvatars avatars={avatars} size={avatars.length > 1 ? 13 : 22} />}
              label={room.title}
              description={subtitle}
              onPress={open}
            />
          );
        }

        return (
          <CompactCollaborationRoomRow
            key={room.id}
            env={env}
            room={room}
            avatars={avatars}
            selected={selectedRoomId === room.id}
            running={running}
            drawer={drawer}
            environmentLabel={environmentLabel}
            onPress={open}
          />
        );
      })}
    </View>
  );
}
