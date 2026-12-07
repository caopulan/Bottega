import {
  collaborationAgentKey,
  defaultCollaborationRoomTitle,
  findWorkerCollaborationRoom,
  collaborationMemberLabel,
  MAX_COLLABORATION_MEMBERS,
  partitionCollaborationProposals,
} from "@t3tools/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationMessage,
  CollaborationRoom,
  EnvironmentId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpRightIcon,
  ChevronLeftIcon,
  FolderIcon,
  MessagesSquareIcon,
  PanelRightOpenIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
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
import { ChatHeaderBar } from "../../chat/ChatHeaderBar";
import { AssistantMessageBody, AssistantMessageFrame } from "../../chat/AssistantMessageBody";
import { CollapsibleUserMessageBody, UserMessageBubble } from "../../chat/UserMessageBubble";
import { MessageAuthorHeading } from "../../chat/TimelineRowParts";
import { TimelineSystemDivider } from "../../chat/TimelineSystemDivider";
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
import { agentSearch, ClawNotice, ClawTime, useClawMutation } from "../openclaw/shared";
import { CollaborationAgentPicker } from "./CollaborationAgentPicker";
import {
  CollaborationMentionComposer,
  type CollaborationMentionComposerHandle,
} from "./CollaborationMentionComposer";
import { CollaborationProposalHistory } from "./CollaborationProposals";
import {
  useChannelNotice,
  useCollaborationDirectory,
  useMemberStateLabels,
  type AvailableCollaborationAgent,
} from "./shared";

function CollaborationMessageCard(props: {
  readonly env: EnvironmentId;
  readonly message: CollaborationMessage;
  readonly members: readonly CollaborationMember[];
  readonly hideWorkerLink?: boolean | undefined;
  readonly onMention?: (member: CollaborationMember) => void;
}) {
  const { env, message, members, hideWorkerLink, onMention } = props;
  const gt = useGT();

  if (message.kind === "notice" || message.author.kind === "system") {
    return (
      <TimelineSystemDivider
        label={message.text}
        detail={<ClawTime at={message.at} />}
        wrapDetail
      />
    );
  }

  if (message.kind === "worker-result") {
    const workerThreadId = message.author.kind === "worker" ? message.author.threadId : null;
    return (
      <article
        aria-label={gt("Worker result from {worker}", { worker: message.author.name })}
        className="grid gap-2 rounded-xl border border-info/30 bg-info/5 p-3 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 items-center gap-1.5">
            <TerminalIcon className="size-3.5 shrink-0 text-info-foreground" />
            <span className="truncate font-semibold text-foreground">{message.author.name}</span>
            <Badge variant="info" size="sm">
              {gt("Worker result · Read-only")}
            </Badge>
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <ClawTime at={message.at} />
            {workerThreadId && !hideWorkerLink && (
              <Link
                to="/$environmentId/$threadId"
                params={{ environmentId: env, threadId: workerThreadId }}
                className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-2 hover:underline"
              >
                {gt("Worker")}
                <ArrowUpRightIcon className="size-3" />
              </Link>
            )}
          </div>
        </div>
        <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-background/80 p-2.5 text-xs leading-relaxed text-foreground">
          {message.text}
        </div>
      </article>
    );
  }

  const author = message.author;
  if (author.kind === "user") {
    return (
      <div className="flex min-w-0 flex-col items-end gap-1">
        <UserMessageBubble>
          <MessageAuthorHeading>{author.name}</MessageAuthorHeading>
          <CollapsibleUserMessageBody text={message.text} />
        </UserMessageBubble>
        <span className="text-xs text-muted-foreground">
          <ClawTime at={message.at} />
        </span>
      </div>
    );
  }
  return (
    <AssistantMessageFrame author={author.name} className="group/timeline-row flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1.5 text-xs">
        {author.kind === "bot" ? (
          <button
            type="button"
            aria-label={gt("Mention {name}", { name: author.name })}
            className="shrink-0 rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onContextMenu={(event) => {
              event.preventDefault();
              const member = members.find((entry) => entry.id === author.memberId);
              if (member) onMention?.(member);
            }}
          >
            <ClawAvatar small />
          </button>
        ) : null}
        <span className="min-w-0 truncate font-medium text-foreground">{author.name}</span>
        <span className="ml-auto shrink-0 text-muted-foreground">
          <ClawTime at={message.at} />
        </span>
      </div>
      <AssistantMessageBody text={message.text} cwd={undefined} parseRawHtml={false} />
    </AssistantMessageFrame>
  );
}

function CollaborationMembersManager(props: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly resolvedProposals: ReturnType<typeof partitionCollaborationProposals>["resolved"];
}) {
  const { env, room, resolvedProposals } = props;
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
                  <ClawAvatar small />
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
                  {stateLabels[member.state]}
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

      <CollaborationProposalHistory proposals={resolvedProposals} />
    </div>
  );
}

function CollaborationRoomConversation(props: {
  readonly env: EnvironmentId;
  readonly roomId: string;
  readonly channelNotice: string | null;
  readonly hideWorkerLink?: boolean | undefined;
  readonly embedded?: boolean | undefined;
}) {
  const { env, roomId, channelNotice, hideWorkerLink, embedded } = props;
  const gt = useGT();
  const [pages, setPages] = useState<number[]>([]);
  const before = pages.at(-1);
  const [embeddedTab, setEmbeddedTab] = useState<"chat" | "members">("chat");

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 80 },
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
  const room = snapshot?.room;

  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const mentionComposer = useRef<CollaborationMentionComposerHandle>(null);

  const scrolling = useRef<HTMLDivElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const following = useRef(true);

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
  }, [before, embeddedTab]);

  const proposals = partitionCollaborationProposals(snapshot?.proposals ?? []);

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
          <CollaborationMembersManager
            env={env}
            room={room}
            resolvedProposals={proposals.resolved}
          />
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

              <ClawNotice
                message={current.error || (!shown && current.isPending ? gt("Loading…") : null)}
              />

              {shown?.messages.map((message) => (
                <CollaborationMessageCard
                  key={message.id}
                  env={env}
                  message={message}
                  members={room?.members ?? []}
                  hideWorkerLink={hideWorkerLink}
                  onMention={(member) => mentionComposer.current?.mention(member)}
                />
              ))}

              {shown && shown.messages.length === 0 && before === undefined && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {room?.workerThreadId
                    ? gt(
                        "No messages yet. Bots here observe worker results and can dispatch the next worker turn automatically.",
                      )
                    : gt("No messages yet. Mention a bot or send a message to begin.")}
                </p>
              )}
            </div>
          </div>

          {room && (
            <CollaborationMentionComposer
              ref={mentionComposer}
              env={env}
              room={room}
              available={!live.error}
              onSent={() => {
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

  const proposals = partitionCollaborationProposals(live.data?.proposals ?? []);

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
                <WorkspaceBreadcrumbText>{gt("Bot chats")}</WorkspaceBreadcrumbText>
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
                  <WorkspaceBreadcrumbText>{room?.title ?? gt("Bot room")}</WorkspaceBreadcrumbText>
                  {room && command.allowed && !room.archived && (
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
                <span className="max-w-36 truncate">{workerShell?.title || gt("Open worker")}</span>
              </Button>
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
            key={roomId}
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
            <CollaborationMembersManager
              env={env}
              room={room}
              resolvedProposals={proposals.resolved}
            />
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
          key={activeRoomId}
          env={env}
          roomId={activeRoomId}
          channelNotice={channelNotice}
          hideWorkerLink
          embedded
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
