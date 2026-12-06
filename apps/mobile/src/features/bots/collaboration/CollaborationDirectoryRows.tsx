import {
  filterCollaborationRooms,
  findWorkerCollaborationRoom,
  partitionCollaborationProposals,
} from "@t3tools/client-runtime/collaboration";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { StackActions, useNavigation, useNavigationState } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText } from "../../../components/ui/AppText";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { useProjects } from "../../../state/entities";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Notice, useOpenClawNavigation } from "../openclaw/controls";
import { useMobileCollaborationDirectory } from "./shared";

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

  const rooms = filterCollaborationRooms(directory.data.rooms, { query, archived });
  if (rooms.length === 0) return null;
  const shownRooms = compact ? rooms.slice(0, 5) : rooms;

  return (
    <View className="gap-0.5">
      {!compact && (
        <AppText className="pt-1 text-xs font-t3-semibold text-foreground-muted">
          {archived ? gt("Archived bot chats") : gt("Bot chats")}
        </AppText>
      )}
      {shownRooms.map((room) => {
        const project = room.projectId
          ? projects.find(
              (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
            )
          : null;
        const running = room.members.some((member) => member.state === "running");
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

        const open = () => go({ view: "room", roomId: room.id, title: room.title });

        if (!compact) {
          return (
            <ListActionRow
              key={room.id}
              icon="bubble.left.and.bubble.right"
              label={room.title}
              description={subtitle}
              onPress={open}
            />
          );
        }

        const selected = selectedRoomId === room.id;
        return (
          <RowPressable
            key={room.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={`min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2 ${
              selected ? "bg-thread-selected" : ""
            }`}
            onPress={open}
          >
            <SymbolView
              name="bubble.left.and.bubble.right"
              size={15}
              tintColorClassName={
                drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted"
              }
            />
            <AppText
              numberOfLines={1}
              className={
                drawer
                  ? "min-w-0 flex-1 text-sm font-t3-medium text-drawer-foreground"
                  : "min-w-0 flex-1 text-sm font-t3-medium"
              }
            >
              {room.title}
            </AppText>
            {environmentLabel ? (
              <AppText numberOfLines={1} className="shrink text-xs text-foreground-muted">
                {environmentLabel}
              </AppText>
            ) : null}
            <AppText className="text-xs text-foreground-muted">
              {running ? gt("Running") : room.members.length}
            </AppText>
          </RowPressable>
        );
      })}
    </View>
  );
}

export function CollaborationWorkerCard(props: {
  readonly env: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const { env, threadId } = props;
  const gt = useGT();
  const navigation = useNavigation();
  const directory = useMobileCollaborationDirectory(env);
  const room = directory.data ? findWorkerCollaborationRoom(directory.data.rooms, threadId) : null;
  const liveRoom = useEnvironmentQuery(
    room && !room.archived
      ? serverEnvironment.collaborationRoom({
          environmentId: env,
          input: { roomId: room.id, limit: 20 },
        })
      : null,
  );

  if (!room || room.archived) return null;

  const pendingCount = partitionCollaborationProposals(liveRoom.data?.proposals ?? [], threadId)
    .pending.length;
  const running = room.members.some((member) => member.state === "running");

  return (
    <View className="pb-1">
      <Pressable
        accessibilityRole="button"
        className="min-h-[44px] android:min-h-[48px] justify-center rounded-lg bg-subtle px-3 py-1.5"
        onPress={() =>
          navigation.dispatch(
            StackActions.push("ThreadCollaboration", {
              environmentId: env,
              threadId,
            }),
          )
        }
      >
        <View className="flex-row items-center justify-between gap-2">
          <AppText numberOfLines={1} className="min-w-0 flex-1 font-t3-medium text-sm">
            {room.title}
          </AppText>
          {pendingCount > 0 ? (
            <AppText className="text-xs font-t3-semibold text-warning-foreground">
              {gt("{count, plural, one {{count} proposal} other {{count} proposals}}", {
                count: pendingCount,
              })}
            </AppText>
          ) : null}
        </View>
        <AppText numberOfLines={1} className="text-xs text-foreground-muted">
          {[
            gt("{count, plural, one {{count} bot} other {{count} bots}}", {
              count: room.members.length,
            }),
            running ? gt("Running") : null,
            room.lastMessage,
          ]
            .filter(Boolean)
            .join(" · ")}
        </AppText>
      </Pressable>
    </View>
  );
}
