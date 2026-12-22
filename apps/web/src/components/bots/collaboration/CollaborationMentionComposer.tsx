import { roomBotPresence } from "@renaissancemind/client-runtime/botWork";
import { BotStatusStrip } from "../BotStatusStrip";
import { RoomStopButton } from "./RoomControls";
import { ClawAvatar } from "../openclaw/OpenClawDirectory";
import type { ChatAttachment, OpenClawAgentAvatar } from "@renaissancemind/contracts";
import {
  roomSendIdentity,
  acknowledgeRoomSend,
} from "@renaissancemind/client-runtime/collaboration";
import { collaborationRecipients } from "@renaissancemind/contracts";
import {
  botMessageAuthorName,
  summarizeBotQuoteText,
  type BotTimelineMessage,
} from "@renaissancemind/client-runtime/openClawTranscript";
import { BotComposerReplyBanner } from "../openclaw/BotComposerReplyBanner";
import { useOpenClawAttachments } from "../openclaw/OpenClawComposerAttachments";
import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  collaborationMemberRoleBadge,
  collaborationMentionIdsForDraft,
  collaborationMemberLabel,
  collaborationRoomDraft,
  editCollaborationRoomDraft,
} from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationMember,
  CollaborationRoom,
  EnvironmentId,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { CircleAlertIcon } from "lucide-react";
import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";

import {
  composerSubmissionIntentForKey,
  detectComposerTrigger,
  extendReplacementRangeForTrailingSpace,
  replaceTextRange,
  type ComposerTrigger,
} from "~/composer-logic";
import { useClientSettings } from "~/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "~/hooks/useSoftwareKeyboardOpen";
import { useTheme } from "~/hooks/useTheme";
import { randomUUID } from "~/lib/utils";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import {
  ComposerPromptEditorTiptap as ComposerPromptEditor,
  type ComposerPromptEditorHandle,
} from "../../ComposerPromptEditorTiptap";
import type { ComposerDraftContextRecords } from "../../composerContextPresentation";
import { ComposerBanner } from "../../chat/ComposerBanner";
import { ComposerSendButton } from "../../chat/ComposerSendButton";
import { ComposerSurface } from "../../chat/ComposerSurface";
import { DeferredComposerCommandMenuLayer } from "../../chat/ComposerCommandMenuLayer";
import {
  ComposerCommandMenu,
  composerSuggestionOptionId,
  type ComposerCommandItem,
} from "../../chat/ComposerCommandMenu";
import { ClawNotice } from "../openclaw/shared";
import { useEnvironment } from "~/state/environments";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
} from "@renaissancemind/shared/composerContextReferences";
import {
  openClawComposerRecord,
  openClawComposerText,
} from "@renaissancemind/shared/openClawComposer";

export interface CollaborationMentionComposerHandle {
  mention(member: CollaborationMember): void;
  focusReply(member?: CollaborationMember | undefined): void;
}

export interface CollaborationComposerSendPayload {
  readonly requestId: string;
  readonly text: string;
  readonly mentions: readonly string[];
  readonly attachments: readonly ChatAttachment[];
  readonly releaseAttachments: () => void;
  readonly replyToId?: string | undefined;
  readonly replyPreview?: string | undefined;
  readonly expectedSettingsVersion?: number | undefined;
}

export function CollaborationMentionComposer({
  env,
  room,
  available,
  ref,
  onDispatchSend,
  reply,
  cancelReply,
  onRevealReply,
  participantAvatars,
  activeMembers,
  canStop,
}: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly available: boolean;
  readonly ref?: Ref<CollaborationMentionComposerHandle>;
  readonly onDispatchSend: (payload: CollaborationComposerSendPayload) => void;
  readonly reply: BotTimelineMessage | null;
  readonly cancelReply: () => void;
  readonly onRevealReply?: ((id: string) => void) | undefined;
  readonly participantAvatars: ReadonlyMap<string, OpenClawAgentAvatar>;
  readonly activeMembers: readonly string[];
  readonly canStop: boolean;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const softwareKeyboard = useSoftwareKeyboardOpen();
  const resolvedTheme = useTheme().resolvedTheme;
  const online = useEnvironment(env)?.connection.phase === "connected";
  const allowed = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState({ collapsed: 0, expanded: 0 });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const listId = useId();
  const [draft, setDraft] = useAtom(collaborationRoomDraft(env, room.id));
  const text = draft?.text ?? "";
  const records = draft?.records ?? [];
  const media = useOpenClawAttachments(
    env,
    room.id,
    !!room.settings && available && online && allowed && !room.archived,
  );
  const scopeKey = JSON.stringify([env, room.id]);
  const sendText = openClawComposerText(text).trim();
  const trigger = detectComposerTrigger(text, selection.expanded);
  const triggerKey = trigger ? `${trigger.rangeStart}:${trigger.rangeEnd}:${trigger.query}` : null;
  const candidates = room.members.filter((member) => member.mode !== "paused");
  const items: ComposerCommandItem[] =
    trigger?.kind !== "path"
      ? []
      : candidates
          .filter((member) =>
            `${collaborationMemberLabel(member, room.members)} ${member.agent.agentId}`
              .toLowerCase()
              .includes(trigger.query.trim().toLowerCase()),
          )
          .map((member) => ({
            id: `openclaw:${member.id}`,
            type: "openclaw",
            bindingId: member.agent.bindingId,
            agentId: member.agent.agentId,
            memberId: member.id,
            label: collaborationMemberLabel(member, room.members),
            description: gt("Mention bot"),
          }));
  const menuOpen = trigger?.kind === "path" && triggerKey !== dismissed;
  const activeItemId =
    highlighted && items.some((item) => item.id === highlighted)
      ? highlighted
      : (items[0]?.id ?? null);
  const contextRecords: ComposerDraftContextRecords = new Map(
    records.flatMap((record) =>
      record.kind === "openclaw" && !("payload" in record)
        ? [[record.contextId, { kind: "openclaw", record } as const] as const]
        : [],
    ),
  );

  const insert = (member: CollaborationMember, current?: ComposerTrigger) => {
    if (member.mode === "paused") return;
    const snapshot = editorRef.current?.readSnapshot();
    const source = snapshot?.value ?? text;
    const rangeStart = current?.rangeStart ?? snapshot?.cursor ?? source.length;
    const rangeEnd = current?.rangeEnd ?? rangeStart;
    const record = openClawComposerRecord({
      label: collaborationMemberLabel(member, room.members),
      environmentId: member.agent.environmentId,
      bindingId: member.agent.bindingId,
      agentId: member.agent.agentId,
      memberId: member.id,
    });
    const prefix = rangeStart > 0 && !/\s/u.test(source[rangeStart - 1] ?? "") ? " " : "";
    const replacement = `${prefix}${formatComposerContextReference(record)} `;
    const end = extendReplacementRangeForTrailingSpace(source, rangeEnd, replacement);
    const next = replaceTextRange(source, rangeStart, end, replacement);
    const nextRecords = [
      ...records.filter((entry) => entry.contextId !== record.contextId),
      record,
    ];
    setDraft({
      draft: editCollaborationRoomDraft(draft, {
        text: next.text,
        mentionIds: [],
        records: nextRecords,
        requestId: randomUUID(),
      }),
    });
    setSelection({ collapsed: next.cursor, expanded: next.cursor });
    setDismissed(null);
    setHighlighted(null);
    window.requestAnimationFrame(() => {
      if (editorRef.current?.readSnapshot().value === next.text) {
        editorRef.current.focusAt(next.cursor);
      }
    });
  };

  const insertSuggestion = (memberId: string | undefined, current: ComposerTrigger) => {
    const member = candidates.find((candidate) => candidate.id === memberId);
    if (member) insert(member, current);
  };

  const mentions = collaborationMentionIdsForDraft(
    text,
    records,
    room.members,
    draft?.mentionIds ?? [],
  );

  useImperativeHandle(ref, () => ({
    mention: (member) => insert(member),
    focusReply: (member) => {
      if (
        member &&
        member.mode !== "paused" &&
        !collaborationRecipients(room, mentions).includes(member.id)
      ) {
        insert(member);
        return;
      }
      window.requestAnimationFrame(() => {
        const snapshot = editorRef.current?.readSnapshot();
        editorRef.current?.focusAt(snapshot ? snapshot.cursor : text.length);
      });
    },
  }));

  const send = () => {
    if (
      (!sendText && !media.attachments.length) ||
      media.busy ||
      !available ||
      !allowed ||
      !online ||
      room.archived
    )
      return;
    const replyTargetId = reply?.sourceMessageId ?? reply?.id;
    const requestId = roomSendIdentity(
      scopeKey,
      {
        body: sendText,
        revision: room.settingsVersion,
        mentions,
        uploads: media.attachments,
        quote: replyTargetId,
      },
      randomUUID,
    );
    const taken = media.take();
    const replyPreview = reply ? summarizeBotQuoteText(reply, gt("Earlier message")) : undefined;
    if (draft?.requestId) setDraft({ draft: null, expectedRequest: draft.requestId });
    setSelection({ collapsed: 0, expanded: 0 });
    setDismissed(null);
    setHighlighted(null);
    acknowledgeRoomSend(scopeKey, requestId);
    onDispatchSend({
      requestId,
      text: sendText,
      mentions,
      attachments: taken.attachments,
      releaseAttachments: taken.release,
      ...(replyTargetId && { replyToId: replyTargetId }),
      ...(replyPreview && { replyPreview }),
      ...(room.settingsVersion !== undefined && {
        expectedSettingsVersion: room.settingsVersion,
      }),
    });
  };

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-4">
      {room.members.length || canStop ? (
        <div className="flex min-w-0 items-center justify-between gap-2 px-0.5">
          <BotStatusStrip
            bots={room.members.map((member) => ({
              id: member.id,
              name: collaborationMemberLabel(member, room.members),
              status: roomBotPresence(member, activeMembers.includes(member.id)),
              roleLabel: collaborationMemberRoleBadge(room, member, {
                lead: gt("Lead"),
                follow: gt("Follow"),
                silent: gt("Mention only"),
              }),
              avatar: (
                <ClawAvatar
                  small
                  avatar={participantAvatars.get(member.id)}
                  name={member.name}
                  identity={member.agent.agentId}
                />
              ),
              selected: mentions.includes(member.id),
              ...(available &&
                allowed &&
                online &&
                !room.archived &&
                member.mode !== "paused" && { mention: () => insert(member) }),
            }))}
          />
          {canStop ? <RoomStopButton env={env} roomId={room.id} /> : null}
        </div>
      ) : null}
      {(sendText || media.attachments.length > 0) &&
        collaborationRecipients(room, mentions).length === 0 && (
          <ClawNotice message={gt("No bot selected. This message will be saved as a room note.")} />
        )}
      <form
        onDragOver={media.dragOver}
        onDrop={media.drop}
        data-chat-composer-form="true"
        className="flex min-w-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            {media.error ? (
              <ComposerBanner.Attachment>
                <ComposerBanner.Root variant="error">
                  <ComposerBanner.Row>
                    <ComposerBanner.Icon>
                      <CircleAlertIcon className="text-error" />
                    </ComposerBanner.Icon>
                    <ComposerBanner.Content>
                      <span role="alert" className="truncate text-error-foreground">
                        {media.error}
                      </span>
                    </ComposerBanner.Content>
                    <ComposerBanner.Actions>
                      <ComposerBanner.Dismiss
                        type="button"
                        aria-label={gt("Dismiss")}
                        onClick={media.clearError}
                      />
                    </ComposerBanner.Actions>
                  </ComposerBanner.Row>
                </ComposerBanner.Root>
              </ComposerBanner.Attachment>
            ) : null}
            {reply ? (
              <BotComposerReplyBanner
                author={botMessageAuthorName(
                  reply,
                  gt("You", { $context: "author of the user's own message" }),
                  gt("Assistant"),
                )}
                preview={summarizeBotQuoteText(reply, gt("Earlier message"))}
                onReveal={
                  onRevealReply ? () => onRevealReply(reply.sourceMessageId ?? reply.id) : undefined
                }
                onCancel={cancelReply}
              />
            ) : null}
            <ComposerSurface.Main>
              <div ref={setAnchor} data-chat-composer-surface className="px-2 py-2 text-sm">
                <DeferredComposerCommandMenuLayer open={menuOpen} anchor={anchor}>
                  <ComposerCommandMenu
                    listId={listId}
                    items={items}
                    resolvedTheme={resolvedTheme}
                    isLoading={false}
                    triggerKind="path"
                    emptyStateText={gt("No matching bots.")}
                    listboxLabel={gt("Bots")}
                    activeItemId={activeItemId}
                    onHighlightedItemChange={setHighlighted}
                    onSelect={(item) => {
                      if (item.type === "openclaw" && trigger?.kind === "path") {
                        insertSuggestion(item.memberId, trigger);
                      }
                    }}
                  />
                </DeferredComposerCommandMenuLayer>
                {room.settings ? media.strip : null}
                <ComposerPromptEditor
                  value={text}
                  cursor={selection.collapsed}
                  richTextEnabled
                  contextRecords={contextRecords}
                  skills={[]}
                  disabled={!available || !allowed || room.archived}
                  placeholder={
                    room.archived
                      ? gt("Restore room to send messages…")
                      : gt("Message room or @mention a bot…")
                  }
                  ariaLabel={gt("Message bots")}
                  suggestionListId={listId}
                  activeSuggestionId={
                    activeItemId ? composerSuggestionOptionId(listId, activeItemId) : undefined
                  }
                  onChange={(nextValue, cursor, expandedCursor) => {
                    const referenced = new Set(
                      collectComposerContextReferences(nextValue).map((entry) => entry.contextId),
                    );
                    setDraft({
                      draft: editCollaborationRoomDraft(draft, {
                        text: nextValue,
                        mentionIds: draft?.mentionIds ?? [],
                        records: records.filter((entry) => referenced.has(entry.contextId)),
                        requestId: randomUUID(),
                      }),
                    });
                    setSelection({ collapsed: cursor, expanded: expandedCursor });
                  }}
                  onCommandKeyDown={(key, event) => {
                    if (menuOpen && items.length > 0) {
                      const index = Math.max(
                        0,
                        items.findIndex((item) => item.id === activeItemId),
                      );
                      if (key === "ArrowDown" || key === "ArrowUp") {
                        const offset = key === "ArrowDown" ? 1 : -1;
                        setHighlighted(items[(index + offset + items.length) % items.length]!.id);
                        return true;
                      }
                      if ((key === "Enter" || key === "Tab") && trigger?.kind === "path") {
                        const item = items[index];
                        if (item?.type === "openclaw") insertSuggestion(item.memberId, trigger);
                        return true;
                      }
                    }
                    if (menuOpen && key === "Escape" && triggerKey) {
                      setDismissed(triggerKey);
                      return true;
                    }
                    if (
                      key === "Enter" &&
                      composerSubmissionIntentForKey({
                        event,
                        keybindings,
                        context: { editableFocus: true },
                        isSoftwareKeyboardOpen: softwareKeyboard,
                        isDraftThread: false,
                        sendShortcut,
                        prompt: text,
                      }) === "foreground"
                    ) {
                      send();
                      return true;
                    }
                    return false;
                  }}
                  onPaste={media.paste}
                  editorRef={editorRef}
                />
                <div className="flex items-end justify-between gap-2 px-1 pt-1">
                  <div>{room.settings ? media.attachButton : null}</div>
                  <ComposerSendButton
                    type="submit"
                    aria-label={gt("Send")}
                    disabled={
                      !available ||
                      !allowed ||
                      !online ||
                      media.busy ||
                      (!sendText && !media.attachments.length)
                    }
                  />
                </div>
              </div>
            </ComposerSurface.Main>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </form>
    </div>
  );
}
