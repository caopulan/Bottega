import { useAtomValue } from "@effect/atom-react";
import { Link, useMatch } from "@tanstack/react-router";
import type {
  CollaborationRoom,
  EnvironmentId,
  OpenClawProjectSession,
  ProjectId,
} from "@t3tools/contracts";
import {
  collaborationRoomRunning,
  openClawProjectSessionRunning,
  type ProjectBotConversationData,
} from "@t3tools/client-runtime/collaboration";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import { useGT } from "gt-react";
import { BotIcon, MessagesSquareIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { serverEnvironment } from "~/state/server";
import { useSidebarMobile } from "../ui/sidebar";
import { ClawAvatar } from "./openclaw/OpenClawDirectory";
import { agentSearch, ClawActivity } from "./openclaw/shared";

const directories = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    claw: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
    collaboration: serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get): ProjectBotConversationData => {
    const sessions: Array<OpenClawProjectSession & { environmentId: EnvironmentId }> = [];
    const rooms: Array<CollaborationRoom & { environmentId: EnvironmentId }> = [];
    for (const source of sources) {
      const claw = Option.getOrUndefined(AsyncResult.value(get(source.claw)));
      const collaboration = Option.getOrUndefined(AsyncResult.value(get(source.collaboration)));
      sessions.push(
        ...(claw?.projectSessions ?? []).map((session) => ({
          ...session,
          environmentId: source.environmentId,
        })),
      );
      rooms.push(
        ...(collaboration?.rooms ?? []).map((room) => ({
          ...room,
          environmentId: source.environmentId,
        })),
      );
    }
    return { sessions, rooms };
  });
});

export function useProjectBotConversations(ids: readonly EnvironmentId[]) {
  return useAtomValue(directories(JSON.stringify(ids)));
}

export function CollaborationRoomAvatarStack({
  environmentId,
  room,
}: {
  readonly environmentId: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const gt = useGT();
  const running = collaborationRoomRunning(room);
  const stop = (event: MouseEvent) => event.stopPropagation();
  return (
    <Link
      to="/bots"
      search={{ env: environmentId, room: room.id }}
      aria-label={gt("Open {title}", { title: room.title })}
      onClick={stop}
      onPointerDown={stop}
      className="relative ml-1 inline-flex h-5 shrink-0 items-center -space-x-1 rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {room.members.slice(0, 3).map((member) => (
        <ClawAvatar key={member.id} small />
      ))}
      {room.members.length > 3 && (
        <span className="pl-2 text-3xs text-muted-foreground">+{room.members.length - 3}</span>
      )}
      {running && (
        <span className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-info" aria-hidden />
      )}
    </Link>
  );
}

export function CollaborationRoomSubsession({
  environmentId,
  room,
}: {
  readonly environmentId: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const gt = useGT();
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const active = selected?.room === room.id && selected.env === environmentId;
  const running = collaborationRoomRunning(room);
  return (
    <Link
      to="/bots"
      search={{ env: environmentId, room: room.id }}
      aria-current={active ? "page" : undefined}
      onClick={isMobile ? () => setOpenMobile(false) : undefined}
      className="flex min-w-0 items-center gap-2 rounded px-1.5 py-1 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-row-hover aria-[current=page]:bg-sidebar-row-active"
    >
      <MessagesSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{room.title}</span>
      {running ? (
        <ClawActivity status="running" />
      ) : (
        <span className="text-3xs text-muted-foreground">
          {gt("{count, plural, one {{count} bot} other {{count} bots}}", {
            count: room.members.length,
          })}
        </span>
      )}
    </Link>
  );
}

export function ProjectBotDirectConversationRow({
  session,
}: {
  readonly session: OpenClawProjectSession & { readonly environmentId: EnvironmentId };
}) {
  const gt = useGT();
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const active =
    selected?.env === session.environmentId &&
    selected.claw === session.bindingId &&
    selected.agent === session.agentId &&
    selected.conversation === session.sessionKey;
  return (
    <Link
      to="/bots"
      search={agentSearch(
        {
          env: session.environmentId,
          agent: { bindingId: session.bindingId, agentId: session.agentId },
        },
        session.sessionKey,
      )}
      aria-current={active ? "page" : undefined}
      onClick={isMobile ? () => setOpenMobile(false) : undefined}
      className="flex h-7 min-w-0 items-center gap-2 rounded-md px-2.5 text-xs text-sidebar-foreground hover:bg-sidebar-row-hover aria-[current=page]:bg-sidebar-row-active"
    >
      <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      {openClawProjectSessionRunning(session) ? (
        <ClawActivity status="running" />
      ) : session.activity === "unread" ? (
        <ClawActivity status="unread" />
      ) : session.status === "failed" ? (
        <span className="text-3xs text-destructive">{gt("Failed")}</span>
      ) : session.status === "needs_you" ? (
        <span className="text-3xs text-warning">{gt("Needs you")}</span>
      ) : session.status === "unavailable" ? (
        <span className="text-3xs text-muted-foreground">{gt("Unavailable")}</span>
      ) : null}
    </Link>
  );
}

export function ProjectBotConversationRows({
  environmentId,
  projectId,
  data,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly data: ProjectBotConversationData;
}) {
  const sessions = data.sessions.filter(
    (session) => session.environmentId === environmentId && session.projectId === projectId,
  );
  const rooms = data.rooms.filter(
    (room) =>
      room.environmentId === environmentId &&
      room.projectId === projectId &&
      room.workerThreadId === null &&
      !room.archived,
  );
  return (
    <>
      {sessions.map((session) => (
        <ProjectBotDirectConversationRow key={session.id} session={session} />
      ))}
      {rooms.map((room) => (
        <CollaborationRoomSubsession key={room.id} environmentId={environmentId} room={room} />
      ))}
    </>
  );
}
