import { useEffect } from "react";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { createBotReplyLookup } from "@renaissancemind/client-runtime/openClawTranscript";
import { RoomActivity, RoomMemberModel } from "./RoomActivity";
import {
  collaborationAgentKey,
  collaborationRoomAvatars,
  defaultCollaborationRoomTitle,
  findWorkerCollaborationRoom,
  collaborationMemberLabel,
  MAX_COLLABORATION_MEMBERS,
  roomDiscussionTimeline,
  canStopCollaborationRoom,
} from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationRoom,
  EnvironmentId,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpRightIcon,
  ChevronLeftIcon,
  FolderIcon,
  FolderTreeIcon,
  MessagesSquareIcon,
  PanelRightOpenIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RefreshCwIcon,
  TerminalIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { useResizableWidth } from "~/hooks/useResizableWidth";
import { observeResize } from "~/lib/observeResize";
import { randomUUID } from "~/lib/utils";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useRightPanelStore } from "~/rightPanelStore";
import { ChatHeaderBar } from "../../chat/ChatHeaderBar";
import { RightPanelResizeHandle } from "../../preview/RightPanelResizeHandle";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../../WorkspaceBreadcrumb";
import { ClawAvatar } from "../openclaw/OpenClawDirectory";
import { BotSessionAvatars } from "../BotSessionAvatars";
import { OpenClawTranscript } from "../openclaw/OpenClawTranscript";
import { collaborationTranscriptMessages } from "@renaissancemind/client-runtime/openClawTranscript";
import { agentSearch, ClawNotice, useClawMutation } from "../openclaw/shared";
import { CollaborationAgentPicker } from "./CollaborationAgentPicker";
import {
  CollaborationMentionComposer,
  type CollaborationMentionComposerHandle,
} from "./CollaborationMentionComposer";
import { WorkerProposal } from "./CollaborationProposals";
import { RoomControls } from "./RoomControls";
import type { BotTimelineMessage } from "@renaissancemind/client-runtime/openClawTranscript";
import {
  useChannelNotice,
  useAvailableCollaborationAgents,
  useCollaborationDirectory,
  useMemberStateLabels,
  type AvailableCollaborationAgent,
} from "./shared";

function CollaborationMembersManager(props: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const { env, room } = props;
  const available = useAvailableCollaborationAgents(env);
  const gt = useGT();
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const { environments } = useEnvironments();
  const stateLabels = useMemberStateLabels();
  const [adding, setAdding] = useState(false);
  const [newAgents, setNewAgents] = useState<CollaborationAgentRef[]>([]);
  const [addRequestId, setAddRequestId] = useState(randomUUID);

  const existingKeys = new Set(room.members.map((member) => collaborationAgentKey(member.agent)));
  const remainingSlots = Math.max(0, MAX_COLLABORATION_MEMBERS - room.members.length);

  return (
    <div className="grid gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {gt("Bots in room ({count})", { count: room.members.length })}
        </h3>
        {command.allowed && !room.archived && remainingSlots > 0 && (
          <Button
            type="button"
            size="xs"
            variant={adding ? "secondary" : "outline"}
            onClick={() => {
              setAdding(!adding);
              setNewAgents([]);
              setAddRequestId(randomUUID());
            }}
          >
            <UserPlusIcon />
            {adding ? gt("Cancel") : gt("Add bots")}
          </Button>
        )}
      </div>

      {adding && (
        <form
          className="grid gap-2.5 rounded-lg border border-border bg-background p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (newAgents.length === 0) return;
            void command.submit(
              {
                kind: "add",
                roomId: room.id,
                requestId: addRequestId,
                agents: newAgents,
              },
              () => {
                setNewAgents([]);
                setAddRequestId(randomUUID());
                setAdding(false);
              },
            );
          }}
        >
          <CollaborationAgentPicker
            env={env}
            selected={newAgents}
            existingAgentKeys={existingKeys}
            maxSelectable={remainingSlots}
            disabled={command.busy}
            onChange={(next) => {
              setNewAgents(next);
              setAddRequestId(randomUUID());
            }}
          />
          <div className="flex justify-end gap-1.5">
            <Button
              type="submit"
              size="xs"
              disabled={
                !command.allowed || !command.online || command.busy || newAgents.length === 0
              }
            >
              {gt("Add selected")}
            </Button>
          </div>
        </form>
      )}

      <ClawNotice message={command.error} />

      <div className="grid gap-2">
        {room.members.map((member) => {
          const isPaused = member.mode === "paused";
          const stateBadgeVariant =
            member.state === "running" ? "info" : member.state === "ready" ? "success" : "outline";
          return (
            <div
              key={member.id}
              className="grid gap-2 rounded-lg border border-border bg-background p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <ClawAvatar
                    small
                    avatar={
                      available.find((a) => a.key === collaborationAgentKey(member.agent))?.avatar
                    }
                    name={member.name}
                    identity={member.agent.agentId}
                  />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">
                      {collaborationMemberLabel(
                        member,
                        room.members,
                        environments.find(
                          (item) => item.environmentId === member.agent.environmentId,
                        )?.label,
                      )}
                    </div>
                    <RoomMemberModel agent={member.agent} sessionKey={member.sessionKey} />
                    <div className="truncate text-2xs text-muted-foreground">
                      {member.sessionKey ? (
                        <Link
                          to="/bots"
                          search={agentSearch(
                            {
                              env: member.agent.environmentId,
                              agent: {
                                bindingId: member.agent.bindingId,
                                agentId: member.agent.agentId,
                              },
                            },
                            member.sessionKey,
                          )}
                          className="underline-offset-2 hover:text-foreground hover:underline"
                        >
                          {gt("Open independent session")}
                        </Link>
                      ) : (
                        gt("Session pending gateway bind")
                      )}
                    </div>
                  </div>
                </div>
                <Badge variant={stateBadgeVariant} size="sm">
                  {member.mode === "paused" ? gt("Paused") : stateLabels[member.state]}
                </Badge>
              </div>

              <div className="flex justify-end gap-1.5">
                {command.allowed && !room.archived && (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={
                        isPaused
                          ? gt("Resume {bot}", { bot: member.name })
                          : gt("Pause {bot}", { bot: member.name })
                      }
                      title={
                        isPaused
                          ? gt("Resume {bot}", { bot: member.name })
                          : gt("Pause {bot}", { bot: member.name })
                      }
                      disabled={command.busy || !command.online}
                      onClick={() =>
                        void command.submit({
                          kind: "mode",
                          roomId: room.id,
                          memberId: member.id,
                          mode: isPaused ? "mention" : "paused",
                        })
                      }
                    >
                      {isPaused ? <PlayIcon /> : <PauseIcon />}
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt("Remove {bot}", { bot: member.name })}
                      title={gt("Remove {bot}", { bot: member.name })}
                      disabled={command.busy || !command.online}
                      onClick={() =>
                        void command.submit({
                          kind: "remove",
                          roomId: room.id,
                          memberId: member.id,
                        })
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CollaborationRoomConversation(props: {
  readonly env: EnvironmentId;
  readonly roomId: string;
  readonly channelNotice: string | null;
  readonly hideWorkerLink?: boolean | undefined;
  readonly embedded?: boolean | undefined;
  readonly threadRef?: ScopedThreadRef | undefined;
}) {
  const { env, roomId, channelNotice, hideWorkerLink, embedded, threadRef } = props;
  const navigate = useNavigate();
  const directory = useCollaborationDirectory(env);
  const gt = useGT();
  const [pages, setPages] = useState<number[]>([]);
  const before = pages.at(-1);
  const [embeddedTab, setEmbeddedTab] = useState<"chat" | "members">("chat");

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 80, live: true },
    }),
  );
  const history = useEnvironmentQuery(
    before !== undefined
      ? serverEnvironment.collaborationRoom({
          environmentId: env,
          input: { roomId, before, limit: 80 },
        })
      : null,
  );
  const current = before !== undefined ? history : live;
  const snapshot = live.data;
  const shown = current.data;

  const scrolling = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [replyLookup] = useState(createBotReplyLookup);
  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const readReplyPage = useAtomQueryRunner(serverEnvironment.collaborationRoom, {
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release the active history lookup when its conversation unmounts
  useEffect(() => replyLookup.cancel, [replyLookup]);
  const revealReply = async (id: string) => {
    if (shown?.messages.some((message) => message.id === id)) {
      following.current = false;
      replyLookup.cancel();
      setReplyStatus(null);
      scrolling.current
        ?.querySelector<HTMLElement>('[data-bot-source="' + CSS.escape(id) + '"]')
        ?.scrollIntoView({ block: "center", behavior: "instant" });
      setReplyFocus(id);
      return;
    }
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    const found = await replyLookup.find(shown?.earlier, async (cursor, signal) => {
      const result = await readReplyPage(
        { environmentId: env, input: { roomId, before: cursor, limit: 80 } },
        { signal },
      );
      if (result._tag !== "Success") return null;
      return {
        found: result.value.messages.some((message) => message.id === id),
        earlier: result.value.earlier,
      };
    });
    if (found === "cancelled") return;
    if (!found?.length) {
      setReplyStatus(gt("Original message is unavailable."));
      return;
    }
    setReplyStatus(null);
    setPages((previous) => [...previous, ...found]);
    following.current = false;
    setReplyFocus(id);
  };
  const room = snapshot?.room;

  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const mentionComposer = useRef<CollaborationMentionComposerHandle>(null);

  const transcript = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the live collaboration room scrolled to the latest message while following
  useLayoutEffect(() => {
    const scroll = scrolling.current;
    const body = transcript.current;
    if (before !== undefined || embeddedTab !== "chat" || !scroll || !body) return;
    const follow = () => {
      if (following.current) scroll.scrollTop = scroll.scrollHeight;
    };
    follow();
    return observeResize(body, follow);
  }, [before, embeddedTab, scrolling]);

  const available = useAvailableCollaborationAgents(env);
  const avatars = new Map(
    room?.members.flatMap((m) => {
      const avatar = available.find((a) => a.key === collaborationAgentKey(m.agent))?.avatar;
      return avatar ? [[m.id, avatar] as const] : [];
    }),
  );
  const [reply, setReply] = useState<BotTimelineMessage | null>(null);
  const groups = shown ? roomDiscussionTimeline(shown, before === undefined) : [];
  if (before === undefined && shown?.liveReplies?.length && groups.at(-1)?.kind !== "messages")
    groups.push({ kind: "messages", messages: [] });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {embedded && room && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant={embeddedTab === "chat" ? "secondary" : "ghost"}
              onClick={() => setEmbeddedTab("chat")}
            >
              <MessagesSquareIcon />
              {gt("Discussion")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={embeddedTab === "members" ? "secondary" : "ghost"}
              onClick={() => setEmbeddedTab("members")}
            >
              <UsersIcon />
              {gt("Bots ({count})", { count: room.members.length })}
            </Button>
          </div>
          <div className="flex items-center gap-1">
            {room.workerThreadId && command.allowed && !room.archived && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Move to top level")}
                title={gt("Move to top level")}
                disabled={command.busy || !command.online}
                onClick={() =>
                  void command.submit({ kind: "promote", roomId: room.id }, () => {
                    if (threadRef)
                      useRightPanelStore.getState().closeSurface(threadRef, "collaboration");
                    void navigate({ to: "/bots", search: { env, room: room.id } });
                  })
                }
              >
                <FolderTreeIcon />
              </Button>
            )}
            {command.allowed && !room.archived && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Regenerate title")}
                title={gt("Regenerate title")}
                disabled={command.busy || !command.online}
                onClick={() => void command.submit({ kind: "regenerateTitle", roomId: room.id })}
              >
                <RefreshCwIcon />
              </Button>
            )}
            <Link
              to="/bots"
              search={{ env, room: room.id }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {gt("Full room")}
              <ArrowUpRightIcon className="size-3" />
            </Link>
            {command.allowed && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={room.archived ? gt("Restore room") : gt("Archive room")}
                title={room.archived ? gt("Restore room") : gt("Archive room")}
                disabled={command.busy || !command.online}
                onClick={() =>
                  void command.submit({
                    kind: "archive",
                    roomId: room.id,
                    archived: !room.archived,
                  })
                }
              >
                {room.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              </Button>
            )}
          </div>
        </div>
      )}

      {room && (
        <div className="border-b border-border px-3 py-1">
          <RoomControls
            env={env}
            room={room}
            canStop={canStopCollaborationRoom(
              room,
              env,
              directory.data?.channel.stop === true,
              snapshot?.liveReplies ?? [],
            )}
          />
        </div>
      )}
      {room?.archived && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            {gt("This room is archived. Restore it to message bots or change members.")}
          </span>
          {command.allowed && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={command.busy || !command.online}
              onClick={() =>
                void command.submit({
                  kind: "archive",
                  roomId: room.id,
                  archived: false,
                })
              }
            >
              <ArchiveRestoreIcon />
              {gt("Restore")}
            </Button>
          )}
        </div>
      )}

      {channelNotice && (
        <div className="border-b border-border bg-muted/30 px-3 py-1.5">
          <ClawNotice message={channelNotice} />
        </div>
      )}

      {embedded && embeddedTab === "members" && room ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <CollaborationMembersManager env={env} room={room} />
        </div>
      ) : (
        <>
          <div
            ref={scrolling}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both"
            onScroll={(event) => {
              const element = event.currentTarget;
              following.current =
                element.scrollHeight - element.clientHeight - element.scrollTop < 80;
            }}
          >
            <div
              ref={transcript}
              className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-2.5 px-3 py-3 sm:px-4"
            >
              <div className="flex items-center justify-between gap-1">
                {shown?.earlier !== null && shown?.earlier !== undefined && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      if (shown.earlier !== null) {
                        setPages([...pages, shown.earlier]);
                        scrolling.current?.scrollTo({ top: 0 });
                      }
                    }}
                  >
                    <ChevronLeftIcon />
                    {gt("Earlier messages")}
                  </Button>
                )}
                {before !== undefined && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      following.current = true;
                      setPages(pages.slice(0, -1));
                    }}
                  >
                    <ArrowDownIcon />
                    {gt("Newer messages")}
                  </Button>
                )}
              </div>

              <ClawNotice message={replyStatus} />
              <ClawNotice
                message={current.error || (!shown && current.isPending ? gt("Loading…") : null)}
              />

              {groups.map((part, index) =>
                part.kind === "proposal" ? (
                  <WorkerProposal
                    key={part.proposal.id}
                    env={env}
                    proposal={part.proposal}
                    canDecide={!room?.archived && before === undefined}
                  />
                ) : (
                  <OpenClawTranscript
                    environmentId={env}
                    focusMessageId={replyFocus}
                    onRevealMessage={(id) =>
                      void revealReply(id).catch(() =>
                        setReplyStatus(gt("Original message is unavailable.")),
                      )
                    }
                    key={part.messages[0]?.id ?? "live"}
                    layout="room"
                    participantAvatars={avatars}
                    onReply={
                      !room?.archived && command.allowed
                        ? (message) => {
                            setPages([]);
                            setReply(message);
                          }
                        : undefined
                    }
                    onInspect={() => {
                      following.current = false;
                    }}
                    messages={collaborationTranscriptMessages(
                      part.messages,
                      env,
                      before === undefined && index === groups.length - 1
                        ? shown?.liveReplies
                        : undefined,
                      shown?.room.members ?? [],
                    )}
                    hideSourceLinks={hideWorkerLink}
                    onMention={(id) => {
                      const member = room?.members.find((m) => m.id === id);
                      if (member) mentionComposer.current?.mention(member);
                    }}
                  />
                ),
              )}

              {shown && shown.messages.length === 0 && before === undefined && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {room?.workerThreadId
                    ? gt(
                        "No messages yet. Worker results and proposed instructions will appear here.",
                      )
                    : gt("No messages yet. Mention a bot or send a message to begin.")}
                </p>
              )}
            </div>
          </div>

          {before === undefined &&
            snapshot?.liveReplies?.map((reply) => (
              <RoomActivity
                key={reply.id}
                env={env}
                roomId={roomId}
                reply={reply}
                canStop={reply.canStop === true}
              />
            ))}
          {room && (
            <CollaborationMentionComposer
              ref={mentionComposer}
              participantAvatars={avatars}
              reply={reply}
              cancelReply={() => setReply(null)}
              env={env}
              room={room}
              available={!live.error}
              onSent={() => {
                setReply(null);
                setPages([]);
                following.current = true;
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

export function CollaborationRoomWorkspace(props: {
  readonly env: EnvironmentId;
  readonly roomId: string;
}) {
  const { env, roomId } = props;
  const gt = useGT();
  const directory = useCollaborationDirectory(env);
  const channelNotice = useChannelNotice(directory.data?.channel);
  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 80 },
    }),
  );
  const room =
    live.data?.room ?? directory.data?.rooms.find((candidate) => candidate.id === roomId) ?? null;
  const agentAvatars = new Map(useAvailableCollaborationAgents(env).map((a) => [a.key, a]));
  const projects = useProjects();
  const project = room?.projectId
    ? projects.find(
        (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
      )
    : null;
  const workerShell = useQuietThreadShell(
    room?.workerThreadId ? { environmentId: env, threadId: room.workerThreadId } : null,
  );
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const [showInspector, setShowInspector] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const resize = useResizableWidth({
    storageKey: "t3.collaborationRoom.width",
    defaultWidth: 320,
    minWidth: 260,
    maxWidth: 520,
    edge: "left",
  });

  return (
    <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ChatHeaderBar reserveNativeControls={!showInspector}>
          <WorkspaceBreadcrumb ariaLabel={gt("Bot room breadcrumb")} className="min-w-0 flex-1">
            <WorkspaceBreadcrumbItem className="shrink">
              <Link
                to="/bots"
                search={{ env }}
                className="flex min-w-0 items-center gap-1.5 rounded-sm text-muted-foreground hover:text-foreground"
              >
                <MessagesSquareIcon className="size-3.5 shrink-0" />
                <WorkspaceBreadcrumbText>{gt("Bot rooms")}</WorkspaceBreadcrumbText>
              </Link>
            </WorkspaceBreadcrumbItem>
            <WorkspaceBreadcrumbSeparator />
            <WorkspaceBreadcrumbItem current className="min-w-0 flex-1">
              {renaming && room ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const trimmed = renameDraft.trim();
                    if (!trimmed) return;
                    void command.submit({ kind: "rename", roomId: room.id, title: trimmed }, () =>
                      setRenaming(false),
                    );
                  }}
                >
                  <Input
                    autoFocus
                    aria-label={gt("Room title")}
                    value={renameDraft}
                    maxLength={200}
                    onChange={(event) => setRenameDraft(event.target.value)}
                  />
                  <Button type="submit" size="xs" disabled={command.busy || !renameDraft.trim()}>
                    {gt("Save")}
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Cancel")}
                    onClick={() => setRenaming(false)}
                  >
                    <XIcon />
                  </Button>
                </form>
              ) : (
                <div className="flex min-w-0 items-center gap-1.5">
                  {room && (
                    <BotSessionAvatars
                      avatars={collaborationRoomAvatars(room, agentAvatars)}
                      size="regular"
                    />
                  )}
                  <WorkspaceBreadcrumbText>{room?.title ?? gt("Bot room")}</WorkspaceBreadcrumbText>
                  {room && command.allowed && !room.archived && (
                    <>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt("Rename room")}
                        title={gt("Rename room")}
                        onClick={() => {
                          setRenameDraft(room.title);
                          setRenaming(true);
                        }}
                      >
                        <PencilIcon />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt("Regenerate title")}
                        title={gt("Regenerate title")}
                        disabled={command.busy || !command.online}
                        onClick={() =>
                          void command.submit({ kind: "regenerateTitle", roomId: room.id })
                        }
                      >
                        <RefreshCwIcon />
                      </Button>
                    </>
                  )}
                  {project && (
                    <Badge variant="outline" size="sm">
                      <FolderIcon />
                      {project.title}
                    </Badge>
                  )}
                </div>
              )}
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>

          <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
            {room?.workerThreadId && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  render={
                    <Link
                      to="/$environmentId/$threadId"
                      params={{ environmentId: env, threadId: room.workerThreadId }}
                    />
                  }
                >
                  <TerminalIcon />
                  <span className="max-w-36 truncate">
                    {workerShell?.title || gt("Open worker")}
                  </span>
                </Button>
                {command.allowed && !room.archived && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt("Move to top level")}
                    title={gt("Move to top level")}
                    disabled={command.busy || !command.online}
                    onClick={() => void command.submit({ kind: "promote", roomId: room.id })}
                  >
                    <FolderTreeIcon />
                  </Button>
                )}
              </>
            )}
            {room && command.allowed && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={room.archived ? gt("Restore room") : gt("Archive room")}
                title={room.archived ? gt("Restore room") : gt("Archive room")}
                disabled={command.busy || !command.online}
                onClick={() =>
                  void command.submit({
                    kind: "archive",
                    roomId: room.id,
                    archived: !room.archived,
                  })
                }
              >
                {room.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              </Button>
            )}
            <Button
              type="button"
              size="icon-xs"
              variant={showInspector ? "secondary" : "ghost"}
              aria-label={gt("Room members and settings")}
              title={gt("Room members and settings")}
              aria-pressed={showInspector}
              onClick={() => setShowInspector(!showInspector)}
            >
              <PanelRightOpenIcon />
            </Button>
          </div>
        </ChatHeaderBar>

        {!room && !live.isPending ? (
          <div className="p-5">
            <ClawNotice message={live.error || gt("This bot room could not be found.")} />
          </div>
        ) : (
          <CollaborationRoomConversation
            key={JSON.stringify([env, roomId])}
            env={env}
            roomId={roomId}
            channelNotice={channelNotice}
          />
        )}
      </div>

      {showInspector && room && (
        <aside
          aria-label={gt("Room members")}
          className="relative hidden min-h-0 shrink-0 flex-col border-l border-border bg-sidebar/40 lg:flex lg:w-[min(var(--resizable-width),44%)]"
          style={{ "--resizable-width": `${resize.width}px` } as CSSProperties}
        >
          <RightPanelResizeHandle
            handlers={resize.handlers}
            label={gt("Resize room members panel")}
            tabIndex={0}
            aria-valuenow={resize.width}
            aria-valuemin={260}
            aria-valuemax={520}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                resize.setWidth(resize.width + (event.key === "ArrowLeft" ? 16 : -16));
              }
            }}
          />
          <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
            <CollaborationMembersManager env={env} room={room} />
          </div>
        </aside>
      )}
    </main>
  );
}

export function CollaborationThreadPanel(props: { readonly threadRef: ScopedThreadRef }) {
  const { environmentId: env, threadId } = props.threadRef;
  const gt = useGT();
  const directory = useCollaborationDirectory(env);
  const channelNotice = useChannelNotice(directory.data?.channel);
  const attachedRoom = findWorkerCollaborationRoom(directory.data?.rooms ?? [], threadId);
  const [createdRoomId, setCreatedRoomId] = useState<string | null>(null);
  const [selectedAgents, setSelectedAgents] = useState<CollaborationAgentRef[]>([]);
  const [selectedEntries, setSelectedEntries] = useState<AvailableCollaborationAgent[]>([]);
  const [requestId, setRequestId] = useState(randomUUID);
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);

  const activeRoomId = attachedRoom?.id ?? createdRoomId;

  if (!directory.supported) {
    return (
      <section className="p-4">
        <ClawNotice
          message={gt("OpenClaw bot collaboration is not enabled on this environment.")}
        />
      </section>
    );
  }

  if (activeRoomId) {
    return (
      <section aria-label={gt("Worker bot room")} className="flex h-full min-h-0 flex-col">
        <CollaborationRoomConversation
          key={JSON.stringify([env, activeRoomId])}
          env={env}
          roomId={activeRoomId}
          channelNotice={channelNotice}
          hideWorkerLink
          embedded
          threadRef={props.threadRef}
        />
      </section>
    );
  }

  if (directory.isPending && !directory.data) {
    return (
      <section className="p-4">
        <ClawNotice message={gt("Loading…")} />
      </section>
    );
  }

  return (
    <section
      aria-label={gt("Create bot room")}
      className="flex h-full min-h-0 flex-col overflow-y-auto p-4 scrollbar-gutter-both"
    >
      <form
        className="mx-auto grid w-full max-w-md gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (selectedAgents.length === 0) return;
          void command.submit(
            {
              kind: "attach",
              requestId,
              threadId,
              agents: selectedAgents,
            },
            (receipt) => {
              setCreatedRoomId(receipt.roomId);
              setSelectedAgents([]);
              setSelectedEntries([]);
              setRequestId(randomUUID());
            },
          );
        }}
      >
        <div className="grid gap-1">
          <h2 className="text-sm font-semibold text-foreground">{gt("Create bot room")}</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {gt("Bots only respond when mentioned.")}
          </p>
        </div>

        <ClawNotice message={channelNotice || directory.error || command.error} />

        <CollaborationAgentPicker
          env={env}
          selected={selectedAgents}
          disabled={command.busy || !command.allowed}
          onChange={(next, entries) => {
            setSelectedAgents(next);
            setSelectedEntries(entries);
            setRequestId(randomUUID());
          }}
        />

        {selectedEntries.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {gt("Room preview: {title}", {
              title: defaultCollaborationRoomTitle(selectedEntries.map((item) => item.name)),
            })}
          </p>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            disabled={
              !command.allowed || !command.online || command.busy || selectedAgents.length === 0
            }
          >
            <UsersIcon />
            {gt("Start bot room")}
          </Button>
        </div>
      </form>
    </section>
  );
}
