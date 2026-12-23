import { useAtomValue } from "@effect/atom-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import { RoomMemberModel, RoomTurnAttention } from "./RoomActivity";
import {
  collaborationAgentKey,
  collaborationRoomAvatars,
  createCollaborationOptimisticSend,
  findWorkerCollaborationRoom,
  collaborationMemberLabel,
  loadCollaborationEarlierHistory,
  loadCollaborationHistoryUntilMessage,
  MAX_COLLABORATION_MEMBERS,
  presentCollaborationRoom,
  roomDiscussionTimeline,
  roomMemberModeOptions,
  canStopCollaborationRoom,
  type CollaborationHistoryState,
  type CollaborationOptimisticSend,
} from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationMemberMode,
  CollaborationRoom,
  EnvironmentId,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { botReferenceCopyTarget } from "@renaissancemind/client-runtime/thread-reference";
import { copyThreadReference } from "~/lib/copyThreadReference";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  FolderIcon,
  FolderTreeIcon,
  LinkIcon,
  MessagesSquareIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  TerminalIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";

import { isElectron } from "~/env";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { randomUUID } from "~/lib/utils";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import { RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY } from "~/rightPanelLayout";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { useRightPanelStore } from "~/rightPanelStore";
import { ChatHeaderBar } from "../../chat/ChatHeaderBar";
import { RightPanelMaximizeControl, WorkspacePanelToggle } from "../../chat/PanelLayoutControls";
import { ScrollToEndButton } from "../../chat/TimelineOverlays";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Spinner } from "../../ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../../WorkspaceBreadcrumb";
import { ClawAvatar } from "../openclaw/OpenClawDirectory";
import { BotSessionAvatars } from "../BotSessionAvatars";
import { BotHostIcon } from "../BotHostIcon";
import { BotSelect } from "../BotSelect";
import { OpenClawTranscript } from "../openclaw/OpenClawTranscript";
import { useBotTranscriptScroll } from "../openclaw/useBotTranscriptScroll";
import { collaborationTranscriptMessages } from "@renaissancemind/client-runtime/openClawTranscript";
import { agentSearch, ClawNotice, useClawMutation } from "../openclaw/shared";
import { CollaborationAgentPicker } from "./CollaborationAgentPicker";
import { CollaborationWorkspacePanel } from "./CollaborationWorkspacePanel";
import {
  CollaborationMentionComposer,
  type CollaborationComposerSendPayload,
  type CollaborationMentionComposerHandle,
} from "./CollaborationMentionComposer";
import { WorkerProposal } from "./CollaborationProposals";
import { RoomSettingsButton } from "./RoomControls";
import type { BotTimelineMessage } from "@renaissancemind/client-runtime/openClawTranscript";
import {
  useChannelNotice,
  useAvailableCollaborationAgents,
  useCollaborationDirectory,
} from "./shared";

function CollaborationMembersManager(props: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
}) {
  const { env, room } = props;
  const available = useAvailableCollaborationAgents(env);
  const gt = useGT();
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const [adding, setAdding] = useState(false);
  const [newAgents, setNewAgents] = useState<CollaborationAgentRef[]>([]);
  const [addRequestId, setAddRequestId] = useState(randomUUID);

  const existingKeys = new Set(room.members.map((member) => collaborationAgentKey(member.agent)));
  const remainingSlots = Math.max(0, MAX_COLLABORATION_MEMBERS - room.members.length);
  const modeLabels = {
    mention: gt("Active"),
    follow: gt("Follow"),
    silent: gt("Mention only"),
    paused: gt("Paused"),
  };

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
          const modeOptions = roomMemberModeOptions(modeLabels, member.mode);
          const modeLabel =
            modeOptions.find((option) => option.value === member.mode)?.label ?? member.mode;
          return (
            <div
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-2.5 text-xs"
            >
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
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">
                      {collaborationMemberLabel(member, room.members, null)}
                    </span>
                    {member.agent.environmentId !== env && (
                      <BotHostIcon env={member.agent.environmentId} />
                    )}
                  </div>
                  <RoomMemberModel agent={member.agent} sessionKey={member.sessionKey} />
                  {member.sessionKey ? (
                    <div className="truncate text-2xs text-muted-foreground">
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
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {command.allowed && !room.archived ? (
                  <>
                    <div className="w-36">
                      <BotSelect
                        label={gt("Bot role")}
                        size="compact"
                        value={member.mode}
                        options={modeOptions}
                        disabled={command.busy || !command.online}
                        onChange={(mode) =>
                          void command.submit({
                            kind: "mode",
                            roomId: room.id,
                            memberId: member.id,
                            mode: mode as CollaborationMemberMode,
                          })
                        }
                      />
                    </div>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={gt("Remove {bot}", { bot: member.name })}
                            disabled={command.busy || !command.online}
                            onClick={() =>
                              void command.submit({
                                kind: "remove",
                                roomId: room.id,
                                memberId: member.id,
                              })
                            }
                          />
                        }
                      >
                        <Trash2Icon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Remove {bot}", { bot: member.name })}</TooltipPopup>
                    </Tooltip>
                  </>
                ) : (
                  <Badge variant="secondary">{modeLabel}</Badge>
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

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 80, live: true },
    }),
  );
  const [historyState, setHistoryState] = useState<CollaborationHistoryState | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRef = useRef<CollaborationHistoryState | null>(null);
  const loadingEarlierRef = useRef(false);
  const historyAbortRef = useRef<AbortController | null>(null);

  const [optimisticSends, setOptimisticSends] = useState<readonly CollaborationOptimisticSend[]>(
    [],
  );
  const attachmentReleasesRef = useRef<Record<string, { sent: boolean; release: () => void }>>({});

  const presented = live.data
    ? presentCollaborationRoom(live.data, historyState, optimisticSends)
    : null;
  const shown = presented?.snapshot ?? null;
  const acknowledgedIds = presented?.acknowledgedRequestIds ?? [];
  if (acknowledgedIds.length > 0) {
    const acknowledgedSet = new Set(acknowledgedIds);
    const remaining = optimisticSends.filter((item) => !acknowledgedSet.has(item.requestId));
    if (remaining.length !== optimisticSends.length) {
      setOptimisticSends(remaining);
    }
  }
  const activeOptimisticKey = optimisticSends.map((item) => item.requestId).join("\n");

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- release staged upload holds once their optimistic send is pruned
  useEffect(() => {
    const activeIds = new Set(activeOptimisticKey ? activeOptimisticKey.split("\n") : []);
    for (const [id, held] of Object.entries(attachmentReleasesRef.current)) {
      if (!activeIds.has(id)) {
        held.release();
        delete attachmentReleasesRef.current[id];
      }
    }
  }, [activeOptimisticKey]);

  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const replyFocusTimerRef = useRef<number | null>(null);
  const readHistoryPage = useAtomQueryRunner(serverEnvironment.collaborationRoom, {
    reportFailure: false,
    suspendOnWaiting: false,
  });

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- clean up in-flight history requests, highlight timers, and delivered attachment holds on unmount
  useEffect(
    () => () => {
      historyAbortRef.current?.abort();
      if (replyFocusTimerRef.current !== null) window.clearTimeout(replyFocusTimerRef.current);
      for (const held of Object.values(attachmentReleasesRef.current)) {
        if (held.sent) held.release();
      }
      attachmentReleasesRef.current = {};
    },
    [],
  );

  const loadEarlier = async () => {
    const liveSnapshot = live.data;
    if (loadingEarlierRef.current || !liveSnapshot) return;
    const activeHistory =
      historyRef.current?.roomId === liveSnapshot.room.id ? historyRef.current : null;
    const cursor = activeHistory ? activeHistory.earlier : liveSnapshot.earlier;
    if (cursor === null) return;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    setHistoryError(null);
    const controller = new AbortController();
    historyAbortRef.current = controller;
    const outcome = await loadCollaborationEarlierHistory({
      history: activeHistory,
      snapshot: liveSnapshot,
      signal: controller.signal,
      readPage: async (before, signal) => {
        const result = await readHistoryPage(
          { environmentId: env, input: { roomId, before, limit: 80 } },
          signal ? { signal } : undefined,
        );
        return result._tag === "Success" ? result.value : null;
      },
    }).catch(() => ({ status: "failed" as const }));
    if (historyAbortRef.current === controller) {
      historyAbortRef.current = null;
      loadingEarlierRef.current = false;
      setLoadingEarlier(false);
    }
    if (outcome.status === "loaded") {
      if (outcome.state !== historyRef.current) {
        scroll.capturePrependAnchor();
        historyRef.current = outcome.state;
        setHistoryState(outcome.state);
      }
    } else if (outcome.status === "failed") {
      setHistoryError(gt("Could not load earlier activity."));
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scroll = useBotTranscriptScroll({
    scrollRef,
    contentRef,
    scopeKey: JSON.stringify([env, roomId]),
    hasData: shown !== null,
    hasMore: shown?.earlier !== null && shown?.earlier !== undefined,
    loadingEarlier,
    historyError,
    leadingItemId: shown ? `${shown.earlier ?? ""}:${shown.messages[0]?.id ?? ""}` : null,
    onLoadEarlier: () => {
      void loadEarlier();
    },
  });

  const flashReplyFocus = (id: string) => {
    if (replyFocusTimerRef.current !== null) window.clearTimeout(replyFocusTimerRef.current);
    setReplyFocus(id);
    replyFocusTimerRef.current = window.setTimeout(() => {
      setReplyFocus((current) => (current === id ? null : current));
    }, 2200);
  };

  const revealReply = async (id: string) => {
    if (shown?.messages.some((message) => message.id === id)) {
      scroll.stopFollowing();
      setReplyStatus(null);
      scrollRef.current
        ?.querySelector<HTMLElement>('[data-bot-source="' + CSS.escape(id) + '"]')
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
      flashReplyFocus(id);
      return;
    }
    const liveSnapshot = live.data;
    if (!liveSnapshot) return;
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    const outcome = await loadCollaborationHistoryUntilMessage({
      targetMessageId: id,
      history: historyRef.current,
      snapshot: liveSnapshot,
      signal: controller.signal,
      readPage: async (before, signal) => {
        const result = await readHistoryPage(
          { environmentId: env, input: { roomId, before, limit: 80 } },
          signal ? { signal } : undefined,
        );
        return result._tag === "Success" ? result.value : null;
      },
    }).catch(() => ({ status: "missing" as const, state: historyRef.current }));
    if (historyAbortRef.current === controller) {
      historyAbortRef.current = null;
      loadingEarlierRef.current = false;
      setLoadingEarlier(false);
    }
    if (outcome.status === "cancelled") return;
    if (outcome.state !== historyRef.current) {
      historyRef.current = outcome.state;
      setHistoryState(outcome.state);
    }
    if (outcome.status === "missing") {
      setReplyStatus(gt("Original message is unavailable."));
      return;
    }
    setReplyStatus(null);
    scroll.stopFollowing();
    flashReplyFocus(id);
  };
  const snapshot = live.data;
  const room = snapshot?.room;

  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const executeCommand = useAtomCommand(serverEnvironment.collaborationCommand, {
    reportFailure: false,
  });
  const mentionComposer = useRef<CollaborationMentionComposerHandle>(null);

  const dispatchOptimisticSend = async (entry: CollaborationOptimisticSend) => {
    const result = await executeCommand({
      environmentId: env,
      input: {
        kind: "send",
        roomId: entry.roomId,
        requestId: entry.requestId,
        text: entry.text,
        mentions: entry.mentions,
        ...(entry.attachments.length > 0 && { attachments: entry.attachments }),
        ...(entry.replyToId && { replyToId: entry.replyToId }),
        ...(entry.expectedSettingsVersion !== undefined && {
          expectedSettingsVersion: entry.expectedSettingsVersion,
        }),
      },
    });
    if (result._tag === "Success") {
      const held = attachmentReleasesRef.current[entry.requestId];
      if (held) held.sent = true;
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === entry.requestId ? { ...item, status: "sent", error: null } : item,
        ),
      );
      return;
    }
    const errorText = isAtomCommandOutcomeUnknown(result)
      ? gt("Connection interrupted. Check the latest state before retrying.")
      : String(squashAtomCommandFailure(result));
    setOptimisticSends((previous) =>
      previous.map((item) =>
        item.requestId === entry.requestId ? { ...item, status: "failed", error: errorText } : item,
      ),
    );
  };

  const handleDispatchSend = (payload: CollaborationComposerSendPayload) => {
    const currentSnapshot = live.data;
    if (!currentSnapshot) return;
    attachmentReleasesRef.current[payload.requestId] = {
      sent: false,
      release: payload.releaseAttachments,
    };
    setReply(null);
    const baselineMaxOrdinal = currentSnapshot.messages.reduce(
      (highest, message) => Math.max(highest, message.ordinal),
      0,
    );
    const entry = createCollaborationOptimisticSend({
      requestId: payload.requestId,
      roomId: currentSnapshot.room.id,
      text: payload.text,
      mentions: payload.mentions,
      attachments: payload.attachments,
      replyToId: payload.replyToId,
      replyPreview: payload.replyPreview,
      expectedSettingsVersion: payload.expectedSettingsVersion,
      baselineMaxOrdinal,
    });
    const acknowledged = new Set(presented?.acknowledgedRequestIds ?? []);
    setOptimisticSends((previous) => [
      ...previous.filter((item) => !acknowledged.has(item.requestId)),
      entry,
    ]);
    scroll.scrollToEnd(false);
    void dispatchOptimisticSend(entry);
  };

  const retryOptimisticSend = (requestId: string) => {
    const entry = optimisticSends.find(
      (item) => item.requestId === requestId && item.status === "failed",
    );
    if (!entry) return;
    if (!command.online) {
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === requestId ? { ...item, error: command.statusLabel } : item,
        ),
      );
      return;
    }
    const retried: CollaborationOptimisticSend = { ...entry, status: "sending", error: null };
    setOptimisticSends((previous) =>
      previous.map((item) => (item.requestId === requestId ? retried : item)),
    );
    void dispatchOptimisticSend(retried);
  };

  const dismissOptimisticSend = (requestId: string) => {
    const held = attachmentReleasesRef.current[requestId];
    if (held) {
      held.release();
      delete attachmentReleasesRef.current[requestId];
    }
    setOptimisticSends((previous) => previous.filter((item) => item.requestId !== requestId));
  };

  const available = useAvailableCollaborationAgents(env);
  const avatars = new Map(
    room?.members.flatMap((m) => {
      const avatar = available.find((a) => a.key === collaborationAgentKey(m.agent))?.avatar;
      return avatar ? [[m.id, avatar] as const] : [];
    }),
  );
  const [reply, setReply] = useState<BotTimelineMessage | null>(null);
  const groups = shown ? roomDiscussionTimeline(shown, true) : [];
  if (shown?.liveReplies?.length && groups.at(-1)?.kind !== "messages")
    groups.push({ kind: "messages", messages: [] });
  const allQuoteMessages = shown
    ? collaborationTranscriptMessages(
        shown.messages,
        env,
        undefined,
        shown.room.members,
        presented?.optimisticMeta,
        shown.room.id,
      )
    : undefined;
  const roomWorking = Boolean(
    room?.members.some((member) => member.state === "running") ||
    (snapshot?.liveReplies?.length ?? 0) > 0 ||
    (presented?.optimisticActiveMemberIds.length ?? 0) > 0,
  );
  const activeMembers = [
    ...new Set([
      ...(snapshot?.liveReplies?.map((item) => item.author.memberId) ?? []),
      ...(presented?.optimisticActiveMemberIds ?? []),
    ]),
  ];

  const agentAvatars = new Map(available.map((a) => [a.key, a]));
  const embeddedRoomActions =
    embedded && room && command.allowed ? (
      <div className="flex flex-wrap items-center gap-2">
        {room.workerThreadId && !room.archived && (
          <Button
            type="button"
            size="xs"
            variant="outline"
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
            {gt("Move to top level")}
          </Button>
        )}
        {!room.archived && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={command.busy || !command.online}
            onClick={() => void command.submit({ kind: "regenerateTitle", roomId: room.id })}
          >
            <RefreshCwIcon />
            {gt("Regenerate title")}
          </Button>
        )}
        <Button
          type="button"
          size="xs"
          variant="outline"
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
          {room.archived ? gt("Restore room") : gt("Archive room")}
        </Button>
      </div>
    ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {embedded && room && (
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <BotSessionAvatars avatars={collaborationRoomAvatars(room, agentAvatars)} />
            <span className="truncate text-xs font-medium text-foreground">{room.title}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <RoomSettingsButton env={env} room={room} footer={embeddedRoomActions}>
              <CollaborationMembersManager env={env} room={room} />
            </RoomSettingsButton>
            <Link
              to="/bots"
              search={{ env, room: room.id }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {gt("Full room")}
              <ArrowUpRightIcon className="size-3" />
            </Link>
          </div>
        </div>
      )}

      {room?.archived && (
        <div className="border-b border-border bg-muted/40">
          <div className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs sm:px-4">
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
        </div>
      )}

      {channelNotice && (
        <div className="border-b border-border bg-muted/30">
          <div className="mx-auto w-full max-w-(--chat-content-max-width) px-3 py-1.5 sm:px-4">
            <ClawNotice message={channelNotice} />
          </div>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
        {(loadingEarlier && shown) || historyError ? (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
            {loadingEarlier && shown ? (
              <div
                role="status"
                className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur-sm"
              >
                <Spinner size="sm" aria-hidden="true" />
                <span>{gt("Loading…")}</span>
              </div>
            ) : historyError ? (
              <div
                role="alert"
                className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1 text-xs text-destructive shadow-sm backdrop-blur-sm"
              >
                <span>{historyError}</span>
                <Button type="button" size="xs" variant="ghost" onClick={() => void loadEarlier()}>
                  <RotateCcwIcon />
                  {gt("Retry")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both"
          onScroll={scroll.onScroll}
          onWheel={scroll.onWheel}
        >
          <div
            ref={contentRef}
            className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-2.5 px-3 py-3 sm:px-4"
          >
            <ClawNotice message={replyStatus} />
            <ClawNotice
              message={live.error || (!shown && live.isPending ? gt("Loading…") : null)}
            />
            {shown &&
              shown.messages.length === 0 &&
              shown.proposals.length === 0 &&
              !roomWorking &&
              !live.error && (
                <ClawNotice
                  message={
                    room?.workerThreadId
                      ? gt(
                          "No messages yet. Worker results and proposed instructions will appear here.",
                        )
                      : gt("No messages yet. Mention a bot or send a message to begin.")
                  }
                />
              )}

            {groups.map((part, index) => {
              if (part.kind === "proposal") {
                return (
                  <div
                    key={part.proposal.id}
                    data-bot-anchor={`proposal:${part.proposal.id}`}
                    className="min-w-0"
                  >
                    <WorkerProposal
                      env={env}
                      proposal={part.proposal}
                      canDecide={!room?.archived}
                    />
                  </div>
                );
              }
              const nextPart = groups[index + 1];
              const groupKey =
                nextPart?.kind === "proposal" ? `before:${nextPart.proposal.id}` : "tail";
              return (
                <OpenClawTranscript
                  environmentId={env}
                  focusMessageId={replyFocus}
                  quoteMessages={allQuoteMessages}
                  onRevealMessage={(id) =>
                    void revealReply(id).catch(() =>
                      setReplyStatus(gt("Original message is unavailable.")),
                    )
                  }
                  key={groupKey}
                  participantAvatars={avatars}
                  onRetryMessage={retryOptimisticSend}
                  onDismissMessage={dismissOptimisticSend}
                  onReply={
                    !room?.archived && command.allowed
                      ? (message) => {
                          setReply(message);
                          const member = message.participantId
                            ? room?.members.find((m) => m.id === message.participantId)
                            : undefined;
                          mentionComposer.current?.focusReply(member);
                        }
                      : undefined
                  }
                  onStopMember={
                    !room?.archived && command.allowed && command.online && !command.busy
                      ? (memberId) =>
                          void command.submit({
                            kind: "stop",
                            roomId,
                            memberId,
                            requestId: randomUUID(),
                          })
                      : undefined
                  }
                  renderTurnAttention={(turn) => {
                    if (!turn.streamingMessage || !turn.participantId) return null;
                    const member = room?.members.find((m) => m.id === turn.participantId);
                    if (!member) return null;
                    const liveReply = shown?.liveReplies?.find(
                      (item) => item.author.memberId === member.id,
                    );
                    return (
                      <RoomTurnAttention
                        roomId={roomId}
                        agent={member.agent}
                        liveReply={liveReply}
                      />
                    );
                  }}
                  onInspect={scroll.stopFollowing}
                  messages={collaborationTranscriptMessages(
                    part.messages,
                    env,
                    index === groups.length - 1 ? shown?.liveReplies : undefined,
                    shown?.room.members ?? [],
                    presented?.optimisticMeta,
                    shown?.room.id ?? roomId,
                  )}
                  hideSourceLinks={hideWorkerLink}
                  onMention={(id) => {
                    const member = room?.members.find((m) => m.id === id);
                    if (member) mentionComposer.current?.mention(member);
                  }}
                />
              );
            })}

            {shown && shown.messages.length === 0 && !shown.liveReplies?.length && (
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
        {scroll.showScrollToEnd ? (
          <ScrollToEndButton
            bottom={8}
            summary={roomWorking ? gt("Working…") : null}
            onScrollToEnd={() => scroll.scrollToEnd(true)}
          />
        ) : null}
      </div>

      {room && (
        <CollaborationMentionComposer
          ref={mentionComposer}
          participantAvatars={avatars}
          activeMembers={activeMembers}
          canStop={canStopCollaborationRoom(
            room,
            env,
            directory.data?.channel.stop === true,
            snapshot?.liveReplies ?? [],
          )}
          reply={reply}
          cancelReply={() => setReply(null)}
          onRevealReply={(id) =>
            void revealReply(id).catch(() => setReplyStatus(gt("Original message is unavailable.")))
          }
          env={env}
          room={room}
          available={!live.error}
          onDispatchSend={handleDispatchSend}
        />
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
  const messages = useMessages();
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
  const narrow = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const [inspectorRequested, setInspectorRequested] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const showInspector = Boolean(room) && inspectorRequested;
  const sheet = narrow && !maximized;
  const { active: animated, durationMs } = usePanelAnimationSettings();
  const storageKey = JSON.stringify([env, roomId]);
  const presence = usePanelPresence(showInspector, "workspace", animated, storageKey, durationMs);
  const closePanel = () => {
    setMaximized(false);
    setInspectorRequested(false);
  };
  const togglePanel = () => {
    if (showInspector) closePanel();
    else setInspectorRequested(true);
  };
  const copyRoom = () =>
    copyThreadReference(
      botReferenceCopyTarget(
        { view: "room", environmentId: env, roomId },
        room?.title ?? gt("Bot room"),
        messages,
      ),
    );
  const runPanelCommand = useEffectEvent((action: string | null) => {
    if (!room) return false;
    if (action === "thread.copyReference") void copyRoom();
    else if (action === "rightPanel.toggle") togglePanel();
    else if (action === "rightPanel.toggleMaximized" && showInspector && !sheet)
      setMaximized(!maximized);
    else if (action === "rightPanel.close" && showInspector) closePanel();
    else return false;
    return true;
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- dispatch workspace right-panel keyboard and menu shortcuts while this collaboration room is mounted
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      const action = resolveShortcutCommand(event, keybindings, {
        context: {
          editableFocus: false,
          composerFocus: false,
          terminalOpen: false,
          terminalFocus: false,
          rightPanelOpen: showInspector,
        },
      });
      if (runPanelCommand(action)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", keydown);
    const stop = window.desktopBridge?.onMenuAction(runPanelCommand);
    return () => {
      window.removeEventListener("keydown", keydown);
      stop?.();
    };
  }, [showInspector, keybindings]);

  const panelToggle = (
    <WorkspacePanelToggle
      open={showInspector}
      available={Boolean(room)}
      shortcut={shortcutLabelForCommand(keybindings, "rightPanel.toggle")}
      onToggle={togglePanel}
    />
  );

  return (
    <main
      ref={setContainer}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
    >
      <div
        data-chat-column
        className={
          showInspector && maximized
            ? "flex w-0 flex-none flex-col overflow-hidden"
            : "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        }
        inert={showInspector && maximized}
      >
        <ChatHeaderBar reserveNativeControls={!showInspector || sheet}>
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
                  className="flex min-w-0 flex-1 items-center gap-1 [-webkit-app-region:no-drag]"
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
                <div className="flex min-w-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
                  {room && (
                    <BotSessionAvatars
                      avatars={collaborationRoomAvatars(room, agentAvatars)}
                      size="regular"
                    />
                  )}
                  <WorkspaceBreadcrumbText>{room?.title ?? gt("Bot room")}</WorkspaceBreadcrumbText>
                  {room && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={gt("Copy link")}
                            onClick={() => void copyRoom()}
                          />
                        }
                      >
                        <LinkIcon />
                      </TooltipTrigger>
                      <TooltipPopup>{gt("Copy link")}</TooltipPopup>
                    </Tooltip>
                  )}
                  {room && command.allowed && !room.archived && (
                    <>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={gt("Rename room")}
                              onClick={() => {
                                setRenameDraft(room.title);
                                setRenaming(true);
                              }}
                            />
                          }
                        >
                          <PencilIcon />
                        </TooltipTrigger>
                        <TooltipPopup>{gt("Rename room")}</TooltipPopup>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={gt("Regenerate title")}
                              disabled={command.busy || !command.online}
                              onClick={() =>
                                void command.submit({ kind: "regenerateTitle", roomId: room.id })
                              }
                            />
                          }
                        >
                          <RefreshCwIcon />
                        </TooltipTrigger>
                        <TooltipPopup>{gt("Regenerate title")}</TooltipPopup>
                      </Tooltip>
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
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt("Move to top level")}
                          disabled={command.busy || !command.online}
                          onClick={() => void command.submit({ kind: "promote", roomId: room.id })}
                        />
                      }
                    >
                      <FolderTreeIcon />
                    </TooltipTrigger>
                    <TooltipPopup>{gt("Move to top level")}</TooltipPopup>
                  </Tooltip>
                )}
              </>
            )}
            {room && command.allowed && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={room.archived ? gt("Restore room") : gt("Archive room")}
                      disabled={command.busy || !command.online}
                      onClick={() =>
                        void command.submit({
                          kind: "archive",
                          roomId: room.id,
                          archived: !room.archived,
                        })
                      }
                    />
                  }
                >
                  {room.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                </TooltipTrigger>
                <TooltipPopup>
                  {room.archived ? gt("Restore room") : gt("Archive room")}
                </TooltipPopup>
              </Tooltip>
            )}
            {room ? (
              <RoomSettingsButton env={env} room={room}>
                <CollaborationMembersManager env={env} room={room} />
              </RoomSettingsButton>
            ) : null}
            {(!showInspector || sheet) && panelToggle}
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

      {presence.present && room && (
        <CollaborationWorkspacePanel
          env={env}
          room={room}
          sheet={sheet}
          workspaceLayoutElement={container}
          open={showInspector}
          maximized={maximized}
          widthStorageKey="t3.collaborationRoom.width"
          sheetAnimationDurationMs={durationMs}
          onCloseSheet={closePanel}
          keybindings={keybindings}
          getShortcutContext={() => ({
            editableFocus: false,
            composerFocus: false,
            terminalOpen: false,
            terminalFocus: false,
            rightPanelOpen: showInspector,
            previewOpen: showInspector,
            previewFocus: false,
            isWeb: !isElectron,
            isDesktop: isElectron,
          })}
          layoutControls={panelToggle}
          inlineLayoutControls={
            <div className="flex h-full shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
              <RightPanelMaximizeControl
                maximized={maximized}
                onToggle={() => setMaximized(!maximized)}
              />
              {panelToggle}
            </div>
          }
        />
      )}
    </main>
  );
}

export function CollaborationThreadPanel(props: { readonly threadRef: ScopedThreadRef }) {
  const { environmentId: env, threadId } = props.threadRef;
  const gt = useGT();
  const available = useAvailableCollaborationAgents(env);
  const directory = useCollaborationDirectory(env);
  const channelNotice = useChannelNotice(directory.data?.channel);
  const attachedRoom = findWorkerCollaborationRoom(directory.data?.rooms ?? [], threadId);
  const [createdRoomId, setCreatedRoomId] = useState<string | null>(null);
  const [selectedAgents, setSelectedAgents] = useState<CollaborationAgentRef[]>([]);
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
        className="mx-auto grid w-full max-w-md gap-3"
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
              setRequestId(randomUUID());
            },
          );
        }}
      >
        <h2 className="text-sm font-semibold text-foreground">{gt("Start bot room")}</h2>

        <ClawNotice
          message={
            directory.error ||
            command.error ||
            (available.length > 0 && selectedAgents.some((agent) => agent.environmentId === env)
              ? channelNotice
              : null)
          }
        />

        <CollaborationAgentPicker
          env={env}
          selected={selectedAgents}
          disabled={command.busy || !command.allowed}
          onChange={(next) => {
            setSelectedAgents(next);
            setRequestId(randomUUID());
          }}
        />

        {available.length > 0 && (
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
        )}
      </form>
    </section>
  );
}
