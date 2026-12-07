import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  collaborationMentionIdsForDraft,
  collaborationMemberLabel,
  collaborationRoomDraft,
  editCollaborationRoomDraft,
} from "@t3tools/client-runtime/collaboration";
import type { CollaborationMember, CollaborationRoom, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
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
import { ComposerSendButton } from "../../chat/ComposerSendButton";
import { ComposerSurface } from "../../chat/ComposerSurface";
import { DeferredComposerCommandMenuLayer } from "../../chat/ComposerCommandMenuLayer";
import {
  ComposerCommandMenu,
  composerSuggestionOptionId,
  type ComposerCommandItem,
} from "../../chat/ComposerCommandMenu";
import { Spinner } from "../../ui/spinner";
import { ClawNotice, useClawMutation } from "../openclaw/shared";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
} from "@t3tools/shared/composerContextReferences";
import { openClawComposerRecord, openClawComposerText } from "@t3tools/shared/openClawComposer";

export interface CollaborationMentionComposerHandle {
  mention(member: CollaborationMember): void;
}

export function CollaborationMentionComposer({
  env,
  room,
  available,
  ref,
  onSent,
}: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly available: boolean;
  readonly ref?: Ref<CollaborationMentionComposerHandle>;
  readonly onSent: () => void;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const softwareKeyboard = useSoftwareKeyboardOpen();
  const resolvedTheme = useTheme().resolvedTheme;
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState({ collapsed: 0, expanded: 0 });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const listId = useId();
  const [draft, setDraft] = useAtom(collaborationRoomDraft(env, room.id));
  const text = draft?.text ?? "";
  const records = draft?.records ?? [];
  const sendText = openClawComposerText(text).trim();
  const trigger = detectComposerTrigger(text, selection.expanded);
  const triggerKey = trigger ? `${trigger.rangeStart}:${trigger.rangeEnd}:${trigger.query}` : null;
  const candidates = room.members.filter((member) => member.mode !== "paused");
  const items: ComposerCommandItem[] =
    trigger?.kind !== "path"
      ? []
      : [
          {
            id: "openclaw:all",
            type: "openclaw" as const,
            bindingId: room.id,
            agentId: "all",
            memberId: "all",
            label: "all",
            description: gt("Mention everyone"),
          },
          ...candidates
            .filter((member) =>
              `${member.name} ${member.agent.agentId}`
                .toLowerCase()
                .includes(trigger.query.trim().toLowerCase()),
            )
            .map((member) => ({
              id: `openclaw:${member.id}`,
              type: "openclaw" as const,
              bindingId: member.agent.bindingId,
              agentId: member.agent.agentId,
              memberId: member.id,
              label: collaborationMemberLabel(member, room.members),
              description: gt("Mention bot"),
            })),
        ].filter((item) =>
          `${item.label} ${item.agentId}`
            .toLowerCase()
            .includes(trigger.query.trim().toLowerCase()),
        );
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

  const insert = (
    item: Extract<ComposerCommandItem, { type: "openclaw" }>,
    current?: ComposerTrigger,
  ) => {
    const snapshot = editorRef.current?.readSnapshot();
    const source = snapshot?.value ?? text;
    const rangeStart = current?.rangeStart ?? snapshot?.cursor ?? source.length;
    const rangeEnd = current?.rangeEnd ?? rangeStart;
    const member = room.members.find((entry) => entry.id === item.memberId);
    const record = openClawComposerRecord({
      label: item.memberId === "all" ? "all" : (member?.name ?? item.label),
      ...(item.memberId !== "all" && member
        ? {
            environmentId: member.agent.environmentId,
            bindingId: member.agent.bindingId,
            agentId: member.agent.agentId,
            memberId: member.id,
          }
        : { bindingId: room.id, agentId: "all", memberId: "all" }),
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

  useImperativeHandle(ref, () => ({
    mention: (member) =>
      insert({
        id: `openclaw:${member.id}`,
        type: "openclaw",
        bindingId: member.agent.bindingId,
        agentId: member.agent.agentId,
        memberId: member.id,
        label: member.name,
        description: gt("Mention bot"),
      }),
  }));

  const send = () => {
    if (
      !sendText ||
      !available ||
      !command.allowed ||
      !command.online ||
      command.busy ||
      room.archived
    )
      return;
    const requestId = draft?.requestId ?? randomUUID();
    const mentions = collaborationMentionIdsForDraft(
      text,
      records,
      room.members,
      draft?.mentionIds ?? [],
    );
    void command.submit(
      { kind: "send", roomId: room.id, requestId, text: sendText, mentions },
      () => {
        setDraft({ draft: null, expectedRequest: requestId });
        setSelection({ collapsed: 0, expanded: 0 });
        setDismissed(null);
        setHighlighted(null);
        onSent();
      },
    );
  };

  return (
    <div className="mx-auto grid w-full max-w-(--chat-content-max-width) gap-2 px-3 pb-3 sm:px-4">
      <ClawNotice message={command.error} />
      <form
        data-chat-composer-form="true"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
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
                        insert(item, trigger);
                      }
                    }}
                  />
                </DeferredComposerCommandMenuLayer>
                <ComposerPromptEditor
                  value={text}
                  cursor={selection.collapsed}
                  richTextEnabled
                  contextRecords={contextRecords}
                  skills={[]}
                  disabled={!available || !command.allowed || command.busy || room.archived}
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
                        if (item?.type === "openclaw") insert(item, trigger);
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
                  onPaste={() => {}}
                  editorRef={editorRef}
                />
                <div className="flex justify-end px-1 pt-1">
                  <ComposerSendButton
                    type="submit"
                    aria-label={gt("Send")}
                    title={gt("Send")}
                    disabled={
                      !available || !command.allowed || !command.online || command.busy || !sendText
                    }
                    aria-busy={command.busy || undefined}
                  >
                    {command.busy ? <Spinner size="sm" aria-hidden="true" /> : null}
                  </ComposerSendButton>
                </div>
              </div>
            </ComposerSurface.Main>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </form>
    </div>
  );
}
