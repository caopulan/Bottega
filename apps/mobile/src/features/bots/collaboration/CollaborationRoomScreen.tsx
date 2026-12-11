import { roomBotPresence } from "@renaissancemind/client-runtime/botWork";
import { useEffect } from "react";
import { useAtomQueryRunner } from "../../../state/use-atom-query-runner";
import {
  botMessageAuthorName,
  collaborationTranscriptMessages,
  createBotReplyLookup,
  summarizeBotQuoteText,
  type BotTimelineMessage,
} from "@renaissancemind/client-runtime/openClawTranscript";
import {
  canStopCollaborationRoom,
  roomSendIdentity,
  acknowledgeRoomSend,
} from "@renaissancemind/client-runtime/collaboration";
import { RoomMemberModel, RoomTurnAttention } from "./RoomActivity";
import {
  AuthPreviewOperateScope,
  collaborationRecipients,
  type CollaborationSettings,
} from "@renaissancemind/contracts";
import {
  roomDiscussionTimeline,
  newCollaborationSettings,
} from "@renaissancemind/client-runtime/collaboration";
import {
  RoomSettingsSheet,
  RoomSettingsFields,
  RoomStopButton,
  WorkerProposal,
} from "./RoomControls";
import { BotStatusStrip } from "../BotStatusStrip";
import { Inspector, useAdaptiveWorkspaceLayout } from "../../layout/AdaptiveWorkspaceLayout";
import { CollaborationFilesInspector } from "./CollaborationFilesInspector";
import { BotSessionAvatars } from "../BotSessionAvatars";
import { BotHostIcon } from "../BotHostIcon";
import { BotComposerReplyBar } from "../openclaw/BotComposerReplyBar";
import { OpenClawAgentAvatar } from "../openclaw/OpenClawAgentAvatar";
import { useOpenClawAttachments } from "../openclaw/OpenClawComposerAttachments";
import { donateCollaborationRoomShareSuggestion } from "../../sharing/share-suggestions";
import { useBotTranscriptViewport } from "../openclaw/useBotTranscriptViewport";
import { OpenClawTranscript } from "../openclaw/OpenClawTranscript";
import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  collaborationAgentKey,
  collaborationRoomAvatars,
  collaborationRoomDraft,
  defaultCollaborationRoomTitle,
  editCollaborationRoomDraft,
  findWorkerCollaborationRoom,
  collaborationMemberLabel,
  collaborationMentionIdsForDraft,
  MAX_COLLABORATION_MEMBERS,
} from "@renaissancemind/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationRoom,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@renaissancemind/contracts";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { ComposerEditor, type ComposerEditorHandle } from "../../../components/ComposerEditor";
import { ComposerCommandPopover } from "../../threads/ComposerCommandPopover";
import { ComposerPopoverAnchor } from "../../threads/ComposerPopoverAnchor";
import { detectComposerMenuTrigger } from "../../threads/use-composer-command-menu";
import { replaceTextRange } from "@renaissancemind/shared/composerTrigger";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
} from "@renaissancemind/shared/composerContextReferences";
import {
  openClawComposerRecord,
  openClawComposerText,
} from "@renaissancemind/shared/openClawComposer";
import { useGT } from "gt-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform, ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import {
  COMPOSER_BOTTOM_GUTTER,
  ComposerSurface,
  useComposerBottomInset,
  useComposerChrome,
} from "../../../components/ComposerSurface";
import { ComposerActionButton } from "../../../components/ComposerToolbar";
import { AppActivityIndicator } from "../../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import { RowPressable } from "../../../components/ui/RowPressable";
import { ScreenContent } from "../../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../../components/ui/ScreenScrollView";
import { SheetHeader } from "../../../components/ui/SheetHeader";
import { useBarOverlap } from "../../../components/ui/useBarInset";
import { uuidv4 } from "../../../lib/uuid";
import { useProjects, useThreadShell } from "../../../state/entities";
import { useEnvironments } from "../../../state/environments";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import { ThreadHeader } from "../../threads/ThreadHeader";
import { useEnvironmentScope } from "../../../state/session";
import {
  Field,
  Loading,
  Notice,
  useOpenClawCommand,
  useOpenClawNavigation,
} from "../openclaw/controls";
import {
  useMobileAvailableCollaborationAgents,
  useMobileChannelNotice,
  useMobileCollaborationDirectory,
  type MobileAvailableCollaborationAgent,
} from "./shared";

function CollaborationAgentPickerMobile(props: {
  readonly env: EnvironmentId;
  readonly selected: readonly CollaborationAgentRef[];
  readonly onChange: (
    next: CollaborationAgentRef[],
    entries: MobileAvailableCollaborationAgent[],
  ) => void;
  readonly existingAgentKeys?: ReadonlySet<string> | undefined;
  readonly maxSelectable?: number | undefined;
  readonly disabled?: boolean | undefined;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(props.env);
  const [query, setQuery] = useState("");
  const available = useMobileAvailableCollaborationAgents(props.env);
  const maxSelectable = props.maxSelectable ?? MAX_COLLABORATION_MEMBERS;
  const selectedKeys = new Set(props.selected.map(collaborationAgentKey));
  const term = query.trim().toLowerCase();
  const filtered = available.filter((item) =>
    !term
      ? true
      : `${item.label} ${item.agent.agentId} ${item.hostLabel ?? ""}`.toLowerCase().includes(term),
  );

  if (available.length === 0) {
    return (
      <View className="gap-2 rounded-xl border border-border p-3">
        <Notice
          text={gt(
            "No OpenClaw assistants are available yet. Connect an OpenClaw Gateway or create an assistant first.",
          )}
        />
        <Button
          label={gt("Connect OpenClaw")}
          icon="server.rack"
          onPress={() => go({ view: "gateway" })}
        />
      </View>
    );
  }

  const toggle = (entry: MobileAvailableCollaborationAgent) => {
    if (props.disabled || props.existingAgentKeys?.has(entry.key)) return;
    const isSelected = selectedKeys.has(entry.key);
    const next: CollaborationAgentRef[] = isSelected
      ? props.selected.filter((candidate) => collaborationAgentKey(candidate) !== entry.key)
      : props.selected.length < maxSelectable
        ? [...props.selected, entry.agent]
        : [...props.selected];
    const nextKeys = new Set(next.map(collaborationAgentKey));
    props.onChange(
      next,
      available.filter((candidate) => nextKeys.has(candidate.key)),
    );
  };

  return (
    <View className="gap-2">
      {available.length > 4 && (
        <AppTextInput
          accessibilityLabel={gt("Search assistants")}
          placeholder={gt("Search assistants…")}
          value={query}
          editable={!props.disabled}
          onChangeText={setQuery}
          className="rounded-lg border border-border px-3 py-2.5 text-foreground"
        />
      )}
      <View className="flex-row items-center justify-between">
        <AppText className="text-xs text-foreground-muted">
          {gt("Select one or more OpenClaw bots")}
        </AppText>
        <AppText className="text-xs text-foreground-muted">
          {props.selected.length}/{maxSelectable}
        </AppText>
      </View>
      <View className="overflow-hidden rounded-xl border border-border">
        {filtered.length === 0 ? (
          <View className="p-3">
            <Notice text={gt("No matching assistants.")} />
          </View>
        ) : (
          filtered.map((entry) => {
            const alreadyJoined = props.existingAgentKeys?.has(entry.key) === true;
            const checked = selectedKeys.has(entry.key);
            const atLimit = !checked && props.selected.length >= maxSelectable;
            return (
              <RowPressable
                key={entry.key}
                accessibilityRole="button"
                accessibilityState={{
                  selected: checked,
                  disabled: Boolean(props.disabled || alreadyJoined || atLimit),
                }}
                disabled={Boolean(props.disabled || alreadyJoined || atLimit)}
                className="min-h-12 flex-row items-center gap-2.5 border-b border-border px-3 py-2"
                onPress={() => toggle(entry)}
              >
                <SymbolView
                  name={checked ? "checkmark.circle.fill" : "circle"}
                  size={18}
                  tintColorClassName={checked ? "accent-primary" : "accent-foreground-muted"}
                />
                <OpenClawAgentAvatar
                  avatar={entry.avatar}
                  name={entry.name}
                  identity={entry.agent.agentId}
                  size={21}
                />
                <View className="min-w-0 flex-1">
                  <View className="flex-row items-center gap-1.5">
                    <AppText numberOfLines={1} className="min-w-0 shrink text-sm font-t3-medium">
                      {entry.label}
                    </AppText>
                    {entry.hostLabel && (
                      <BotHostIcon env={entry.agent.environmentId} label={entry.hostLabel} />
                    )}
                  </View>
                  {checked && <RoomMemberModel agent={entry.agent} sessionKey={entry.sessionKey} />}
                </View>
                {alreadyJoined ? (
                  <AppText className="text-xs text-foreground-muted">{gt("In room")}</AppText>
                ) : !entry.ready ? (
                  <AppText className="text-xs text-foreground-muted">{gt("Offline")}</AppText>
                ) : null}
              </RowPressable>
            );
          })
        )}
      </View>
    </View>
  );
}

function MobileMembersSection(props: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly hideWorkerLink?: boolean | undefined;
  readonly afterDismiss: (run: () => void) => void;
}) {
  const { env, room, hideWorkerLink, afterDismiss } = props;
  const available = useMobileAvailableCollaborationAgents(env);
  const gt = useGT();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const { environments } = useEnvironments();
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);

  const [adding, setAdding] = useState(false);
  const [newAgents, setNewAgents] = useState<CollaborationAgentRef[]>([]);
  const [addRequestId, setAddRequestId] = useState(uuidv4);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(room.title);

  const existingKeys = new Set(room.members.map((member) => collaborationAgentKey(member.agent)));
  const remainingSlots = Math.max(0, MAX_COLLABORATION_MEMBERS - room.members.length);

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <AppText className="text-xs font-t3-semibold text-foreground-muted">
          {gt("Bots in room ({count})", { count: room.members.length })}
        </AppText>
        {canCommand && !room.archived && remainingSlots > 0 && (
          <Button
            icon="person.badge.plus"
            label={adding ? gt("Cancel") : gt("Add bots")}
            onPress={() => {
              setAdding(!adding);
              setNewAgents([]);
              setAddRequestId(uuidv4());
            }}
          />
        )}
      </View>

      {adding && (
        <View className="gap-2 rounded-xl border border-border p-3">
          <CollaborationAgentPickerMobile
            env={env}
            selected={newAgents}
            existingAgentKeys={existingKeys}
            maxSelectable={remainingSlots}
            disabled={command.busy}
            onChange={(next) => {
              setNewAgents(next);
              setAddRequestId(uuidv4());
            }}
          />
          <Button
            tone="primary"
            label={gt("Add selected")}
            loading={command.busy}
            disabled={!canCommand || !command.online || command.busy || newAgents.length === 0}
            onPress={() =>
              void command.run(
                {
                  kind: "add",
                  roomId: room.id,
                  requestId: addRequestId,
                  agents: newAgents,
                },
                () => {
                  setNewAgents([]);
                  setAddRequestId(uuidv4());
                  setAdding(false);
                },
              )
            }
          />
        </View>
      )}

      <Notice text={command.error} />

      {room.members.map((member) => (
        <View key={member.id} className="gap-2 rounded-xl border border-border p-3">
          <View className="flex-row items-center justify-between gap-2">
            <OpenClawAgentAvatar
              name={member.name}
              identity={member.agent.agentId}
              avatar={
                available.find((item) => item.key === collaborationAgentKey(member.agent))?.avatar
              }
              size={28}
            />
            <View className="min-w-0 flex-1">
              <View className="flex-row items-center gap-1.5">
                <AppText numberOfLines={1} className="min-w-0 shrink font-t3-medium text-sm">
                  {collaborationMemberLabel(member, room.members, null)}
                </AppText>
                {member.agent.environmentId !== env && (
                  <BotHostIcon env={member.agent.environmentId} />
                )}
              </View>
              <RoomMemberModel agent={member.agent} sessionKey={member.sessionKey} />
            </View>
            <View className="flex-row items-center gap-1.5">
              {member.sessionKey &&
                environments.some((item) => item.environmentId === member.agent.environmentId) && (
                  <IconButton
                    accessibilityLabel={gt("Open independent session")}
                    icon="arrow.up.right"
                    onPress={() =>
                      afterDismiss(() =>
                        selectDetail({
                          name: "OpenClawWorkspace",
                          params: {
                            environmentId: member.agent.environmentId,
                            view: "chat",
                            bindingId: member.agent.bindingId,
                            agentId: member.agent.agentId,
                            sessionKey: member.sessionKey!,
                            title: member.name,
                          },
                        }),
                      )
                    }
                  />
                )}
              {canCommand && !room.archived && (
                <IconButton
                  icon="trash"
                  accessibilityLabel={gt("Remove {bot}", { bot: member.name })}
                  disabled={command.busy || !command.online}
                  onPress={() =>
                    void command.run({
                      kind: "remove",
                      roomId: room.id,
                      memberId: member.id,
                    })
                  }
                />
              )}
            </View>
          </View>

          {canCommand && !room.archived && (
            <View className="flex-row flex-wrap gap-1.5">
              <Button
                tone="secondary"
                label={member.mode === "paused" ? gt("Resume") : gt("Pause")}
                disabled={command.busy || !command.online}
                onPress={() =>
                  void command.run({
                    kind: "mode",
                    roomId: room.id,
                    memberId: member.id,
                    mode: member.mode === "paused" ? "mention" : "paused",
                  })
                }
              />
            </View>
          )}
        </View>
      ))}
      <View className="gap-2 border-t border-border pt-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <View className="flex-row flex-wrap gap-2">
            {room.workerThreadId && !hideWorkerLink && (
              <Button
                label={gt("Open worker")}
                onPress={() =>
                  afterDismiss(() =>
                    navigation.dispatch(
                      StackActions.push("Thread", {
                        environmentId: env,
                        threadId: room.workerThreadId!,
                      }),
                    ),
                  )
                }
              />
            )}
            {room.workerThreadId && canCommand && !room.archived ? (
              <Button
                label={gt("Move to top level")}
                disabled={command.busy || !command.online}
                onPress={() => void command.run({ kind: "promote", roomId: room.id })}
              />
            ) : null}
            {canCommand && !room.archived ? (
              <IconButton
                accessibilityLabel={gt("Regenerate title")}
                icon="arrow.clockwise"
                disabled={command.busy || !command.online}
                onPress={() => void command.run({ kind: "regenerateTitle", roomId: room.id })}
              />
            ) : null}
            {canCommand && !room.archived && (
              <Button
                label={renaming ? gt("Cancel") : gt("Rename")}
                onPress={() => {
                  setTitleDraft(room.title);
                  setRenaming(!renaming);
                }}
              />
            )}
            {canCommand && (
              <Button
                label={room.archived ? gt("Restore room") : gt("Archive room")}
                disabled={command.busy || !command.online}
                onPress={() =>
                  void command.run({
                    kind: "archive",
                    roomId: room.id,
                    archived: !room.archived,
                  })
                }
              />
            )}
          </View>
        </View>

        {renaming && (
          <View className="gap-2 pt-1">
            <Field
              label={gt("Room title")}
              value={titleDraft}
              maxLength={200}
              onChangeText={setTitleDraft}
            />
            <Button
              tone="primary"
              label={gt("Save")}
              loading={command.busy}
              disabled={!titleDraft.trim() || !command.online}
              onPress={() =>
                void command.run(
                  { kind: "rename", roomId: room.id, title: titleDraft.trim() },
                  () => setRenaming(false),
                )
              }
            />
          </View>
        )}
      </View>
    </View>
  );
}

export function CollaborationCreateView(props: {
  readonly env: EnvironmentId;
  readonly initialProjectId?: ProjectId | null | undefined;
}) {
  const { env, initialProjectId } = props;
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const projects = useProjects().filter(
    (project) => project.environmentId === env && !project.isScratch,
  );
  const directory = useMobileCollaborationDirectory(env);
  const channelNotice = useMobileChannelNotice(directory.data?.channel);
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);

  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState<ProjectId | null>(initialProjectId ?? null);
  const [selectedAgents, setSelectedAgents] = useState<CollaborationAgentRef[]>([]);
  const [selectedEntries, setSelectedEntries] = useState<MobileAvailableCollaborationAgent[]>([]);
  const [requestId, setRequestId] = useState(uuidv4);

  const [customSettings, setSettings] = useState<CollaborationSettings | null>(null);
  const settings = newCollaborationSettings(selectedAgents, customSettings);
  const suggestedTitle = defaultCollaborationRoomTitle(
    selectedEntries.map((entry) => entry.name),
    gt("Bot room"),
  );
  const effectiveTitle = title.trim() || suggestedTitle;

  return (
    <View className="gap-3">
      <Field
        label={gt("Room title (optional)")}
        placeholder={suggestedTitle}
        value={title}
        maxLength={200}
        onChangeText={(value) => {
          setTitle(value);
          setRequestId(uuidv4());
        }}
      />

      <View className="gap-1.5">
        <AppText className="text-sm font-t3-medium">{gt("Project scope")}</AppText>
        <View className="flex-row flex-wrap gap-2">
          <Button
            tone={projectId === null ? "primary" : "secondary"}
            label={gt("No project")}
            onPress={() => {
              setProjectId(null);
              setRequestId(uuidv4());
            }}
          />
          {projects.map((project) => (
            <Button
              key={project.id}
              tone={projectId === project.id ? "primary" : "secondary"}
              label={project.title}
              onPress={() => {
                setProjectId(project.id);
                setRequestId(uuidv4());
              }}
            />
          ))}
        </View>
      </View>

      <CollaborationAgentPickerMobile
        env={env}
        selected={selectedAgents}
        disabled={command.busy || !canCommand}
        onChange={(next, entries) => {
          setSelectedAgents(next);
          setSelectedEntries(entries);
          setRequestId(uuidv4());
        }}
      />

      {directory.data?.roomControls && (
        <RoomSettingsFields
          settings={settings}
          members={selectedEntries}
          onChange={(v) => {
            setSettings(v);
            setRequestId(uuidv4());
          }}
        />
      )}
      <Notice text={channelNotice || command.error} />

      <Button
        tone="primary"
        icon="plus.bubble"
        label={gt("Create room")}
        loading={command.busy}
        disabled={!canCommand || !command.online || command.busy || selectedAgents.length === 0}
        onPress={() =>
          void command.run(
            {
              kind: "create",
              requestId,
              title: effectiveTitle,
              autoTitle: title.trim().length === 0,
              projectId,
              agents: selectedAgents,
              ...(directory.data?.roomControls && { settings }),
            },
            (receipt) => {
              go({ view: "room", roomId: receipt.roomId, title: effectiveTitle });
            },
          )
        }
      />
    </View>
  );
}

function CollaborationRoomSettings({
  env,
  roomId,
  onClose,
  hideWorkerLink,
}: {
  env: EnvironmentId;
  roomId: string;
  onClose: () => void;
  hideWorkerLink?: boolean;
}) {
  const directory = useMobileCollaborationDirectory(env);
  const query = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 60, live: true },
    }),
  );
  const room =
    query.data?.room ?? directory.data?.rooms.find((candidate) => candidate.id === roomId);
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const afterDismiss = useRef<(() => void) | undefined>(undefined);
  const [closing, setClosing] = useState(false);
  if (!room) return null;
  return (
    <RoomSettingsSheet
      env={env}
      room={room}
      canCommand={canCommand}
      open={!closing}
      onClose={() => {
        const next = afterDismiss.current;
        afterDismiss.current = undefined;
        onClose();
        next?.();
      }}
    >
      <MobileMembersSection
        env={env}
        room={room}
        hideWorkerLink={hideWorkerLink}
        afterDismiss={(run) => {
          afterDismiss.current = run;
          setClosing(true);
        }}
      />
    </RoomSettingsSheet>
  );
}

export function CollaborationRoomAppBar({
  env,
  roomId,
  title,
  active,
}: {
  readonly env: EnvironmentId;
  readonly roomId: string;
  readonly title: string | undefined;
  readonly active: boolean;
}) {
  const gt = useGT();
  const { showInspector } = useAdaptiveWorkspaceLayout();
  const navigation = useNavigation();
  const directory = useMobileCollaborationDirectory(env);
  const room = directory.data?.rooms.find((candidate) => candidate.id === roomId);
  const [openedFilesRoom, setOpenedFilesRoom] = useState<string | null>(null);
  const worker = useThreadShell(
    room?.workerThreadId ? { environmentId: env, threadId: room.workerThreadId } : null,
  );
  const projects = useProjects();
  const canOpenFiles =
    !!room &&
    (!!worker?.worktreePath ||
      projects.some((project) => project.environmentId === env && !project.isScratch));
  const canOpenBrowser = useEnvironmentScope(env, AuthPreviewOperateScope);
  const filesSelected = openedFilesRoom === roomId;
  const agentAvatars = new Map(useMobileAvailableCollaborationAgents(env).map((a) => [a.key, a]));
  const displayTitle = room?.title || title || gt("Bot room");
  const subtitle = room || title ? gt("Bot room") : undefined;
  const [settingsRoom, setSettingsRoom] = useState<string | null>(null);
  return (
    <>
      <ThreadHeader
        title={displayTitle}
        environmentId={env}
        hasThreadCwd={room !== undefined}
        cwd={null}
        canOpenFiles={canOpenFiles}
        inspectorMode={filesSelected ? "files" : null}
        onOpenFilesInspector={() => {
          Keyboard.dismiss();
          setOpenedFilesRoom(roomId);
          showInspector();
        }}
        browser={{
          available: canOpenBrowser,
          open: () => {
            Keyboard.dismiss();
            navigation.navigate("ThreadLocalPreview", { environmentId: env, url: "" });
          },
        }}
        extraActions={
          room
            ? [
                {
                  accessibilityLabel: gt("Room settings"),
                  icon: "gearshape",
                  onPress: () => {
                    Keyboard.dismiss();
                    setSettingsRoom(roomId);
                  },
                },
              ]
            : undefined
        }
        subtitle={subtitle}
        interactiveTitle={
          room ? (
            <View className="max-w-64 flex-row items-center justify-center gap-2">
              <BotSessionAvatars avatars={collaborationRoomAvatars(room, agentAvatars)} size={22} />
              <View className="min-w-0 shrink">
                <AppText numberOfLines={1} className="font-t3-semibold">
                  {displayTitle}
                </AppText>
                <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                  {subtitle}
                </AppText>
              </View>
            </View>
          ) : undefined
        }
      />
      {active && room && filesSelected ? (
        <Inspector
          content={{
            active: "files",
            resetKeys: [env, room.id],
            panes: [
              {
                key: "files",
                render: () => <CollaborationFilesInspector key={room.id} env={env} room={room} />,
              },
            ],
          }}
        />
      ) : null}
      {active && settingsRoom === roomId ? (
        <CollaborationRoomSettings
          env={env}
          roomId={roomId}
          onClose={() => setSettingsRoom(null)}
        />
      ) : null}
    </>
  );
}

export function CollaborationRoomChatView(props: {
  readonly env: EnvironmentId;
  readonly roomId: string;
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const { env, roomId, hideWorkerLink } = props;
  const gt = useGT();
  const chrome = useComposerChrome();
  const bottom = useComposerBottomInset();
  const headerOverlap = useBarOverlap();
  const directory = useMobileCollaborationDirectory(env);
  const channelNotice = useMobileChannelNotice(directory.data?.channel);

  const [before, setBefore] = useState<number | undefined>();
  const editor = useRef<ComposerEditorHandle>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);
  const viewport = useBotTranscriptViewport(scroll);
  const [reply, setReply] = useState<BotTimelineMessage | null>(null);
  const scopeKey = JSON.stringify([env, roomId]);

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 60, live: true },
    }),
  );
  const history = useEnvironmentQuery(
    before !== undefined
      ? serverEnvironment.collaborationRoom({
          environmentId: env,
          input: { roomId, before, limit: 60 },
        })
      : null,
  );
  const current = before !== undefined ? history : live;
  const snapshot = live.data;
  const shown = current.data;

  const [replyLookup] = useState(createBotReplyLookup);
  const [replyFocus, setReplyFocus] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState<string | null>(null);
  const readReplyPage = useAtomQueryRunner(serverEnvironment.collaborationRoom, {
    reportFailure: false,
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- release the active history lookup when its conversation unmounts
  useEffect(() => replyLookup.cancel, [replyLookup]);
  const revealReply = async (id: string) => {
    if (shown?.messages.some((message) => message.id === id)) {
      atEnd.current = false;
      replyLookup.cancel();
      setReplyStatus(null);
      viewport.reveal(id);
      setReplyFocus(id);
      return;
    }
    setReplyStatus(gt("Finding original message…"));
    setReplyFocus(null);
    const found = await replyLookup.find(shown?.earlier, async (cursor, signal) => {
      const result = await readReplyPage(
        { environmentId: env, input: { roomId, before: cursor, limit: 60 } },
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
    setBefore(found.at(-1));
    atEnd.current = false;
    setReplyFocus(id);
  };
  const room = snapshot?.room;

  const [draft, setDraft] = useAtom(collaborationRoomDraft(env, roomId));
  const text = draft?.text ?? "";
  const records = draft?.records ?? [];
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const trigger =
    selection.start === selection.end ? detectComposerMenuTrigger(text, selection.end) : null;
  const mentionItems =
    room && trigger?.kind === "path"
      ? room.members
          .filter((member) => member.mode !== "paused")
          .map((member) => ({
            id: `openclaw:${member.id}`,
            type: "openclaw" as const,
            bindingId: member.agent.bindingId,
            agentId: member.agent.agentId,
            memberId: member.id,
            label: collaborationMemberLabel(member, room.members),
            description: gt("Mention bot"),
          }))
          .filter((item) =>
            `${item.label} ${item.agentId}`
              .toLowerCase()
              .includes(trigger.query.trim().toLowerCase()),
          )
      : [];

  const available = useMobileAvailableCollaborationAgents(env);
  const avatars = new Map(
    room?.members.flatMap((m) => {
      const avatar = available.find((a) => a.key === collaborationAgentKey(m.agent))?.avatar;
      return avatar ? [[m.id, avatar] as const] : [];
    }),
  );
  const groups = shown ? roomDiscussionTimeline(shown, before === undefined) : [];
  if (before === undefined && shown?.liveReplies?.length && groups.at(-1)?.kind !== "messages")
    groups.push({ kind: "messages", messages: [] });
  const media = useOpenClawAttachments(
    env,
    roomId,
    !!room?.settings && canCommand && command.online && !room.archived,
  );

  const canCompose = Boolean(
    canCommand && command.online && room && !room.archived && !live.error && before === undefined,
  );

  const insertRecord = (record: ReturnType<typeof openClawComposerRecord>) => {
    const rangeStart = trigger?.kind === "path" ? trigger.rangeStart : selection.start;
    const rangeEnd = trigger?.kind === "path" ? trigger.rangeEnd : selection.end;
    const prefix = rangeStart > 0 && !/\s/u.test(text[rangeStart - 1] ?? "") ? " " : "";
    const result = replaceTextRange(
      text,
      rangeStart,
      rangeEnd,
      `${prefix}${formatComposerContextReference(record)} `,
    );
    setDraft({
      draft: editCollaborationRoomDraft(draft, {
        text: result.text,
        mentionIds: draft?.mentionIds ?? [],
        records: [...records.filter((entry) => entry.contextId !== record.contextId), record],
        requestId: uuidv4(),
      }),
    });
    setSelection({ start: result.cursor, end: result.cursor });
  };

  const insertMember = (member: CollaborationMember) => {
    if (
      !canCommand ||
      !command.online ||
      !room ||
      room.archived ||
      live.error ||
      member.mode === "paused" ||
      command.busy
    )
      return;
    insertRecord(
      openClawComposerRecord({
        label: collaborationMemberLabel(member, room.members),
        environmentId: member.agent.environmentId,
        bindingId: member.agent.bindingId,
        agentId: member.agent.agentId,
        memberId: member.id,
      }),
    );
    editor.current?.focus();
  };

  const mentions = room
    ? collaborationMentionIdsForDraft(text, records, room.members, draft?.mentionIds ?? [])
    : [];
  const sendMessage = () => {
    const trimmed = openClawComposerText(text).trim();
    if (!canCompose || !room || (!trimmed && !media.attachments.length) || media.busy) return;
    const requestId = roomSendIdentity(
      scopeKey,
      {
        body: trimmed,
        revision: room.settingsVersion,
        mentions,
        uploads: media.attachments,
        quote: reply?.sourceMessageId ?? reply?.id,
      },
      uuidv4,
    );

    const draftRequest = draft?.requestId;
    void command.run(
      {
        kind: "send",
        roomId: room.id,
        requestId,
        text: trimmed,
        mentions,
        ...(media.attachments.length && { attachments: media.attachments }),
        ...(reply && { replyToId: reply.sourceMessageId ?? reply.id }),
        ...(room.settingsVersion !== undefined && {
          expectedSettingsVersion: room.settingsVersion,
        }),
      },
      () => {
        media.clear();
        setReply(null);
        acknowledgeRoomSend(scopeKey, requestId);
        if (draftRequest) setDraft({ draft: null, expectedRequest: draftRequest });
        setSelection({ start: 0, end: 0 });
        atEnd.current = true;
        void donateCollaborationRoomShareSuggestion({
          environmentId: env,
          roomId: room.id,
          title: room.title,
        }).catch(() => undefined);
      },
    );
  };

  const followLatest = () => {
    viewport.refresh();
    if (atEnd.current && before === undefined) scroll.current?.scrollToEnd({ animated: false });
  };
  return (
    <KeyboardAvoidingView
      automaticOffset
      enabled={Platform.OS === "ios"}
      behavior="padding"
      className="min-h-0 flex-1"
    >
      <ScreenScrollView
        ref={scroll}
        className="flex-1"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="never"
        contentContainerClassName="gap-3 px-4 pb-3"
        contentContainerStyle={{ paddingTop: headerOverlap + 12 }}
        scrollIndicatorInsets={{ top: headerOverlap }}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent: event }) => {
          const latest = viewport.onScroll(event);
          if (latest !== null) atEnd.current = latest;
        }}
        onLayout={followLatest}
        onContentSizeChange={followLatest}
      >
        <Notice text={replyStatus} />
        <Notice text={channelNotice} />

        {!shown && current.isPending ? (
          <Loading error={current.error} retry={current.refresh} />
        ) : current.error ? (
          <Notice text={current.error} />
        ) : null}

        {room?.archived && (
          <View className="gap-2 rounded-xl border border-border bg-subtle p-3">
            <Notice
              text={gt("This room is archived. Restore it to message bots or change members.")}
            />
            {canCommand && (
              <Button
                label={gt("Restore room")}
                disabled={command.busy || !command.online}
                onPress={() =>
                  void command.run({
                    kind: "archive",
                    roomId: room.id,
                    archived: false,
                  })
                }
              />
            )}
          </View>
        )}

        {shown && (
          <>
            {shown.earlier !== null && (
              <Button
                label={gt("Earlier messages")}
                onPress={() => {
                  setBefore(shown.earlier ?? undefined);
                  scroll.current?.scrollTo({ y: 0, animated: false });
                }}
              />
            )}
            {before !== undefined && (
              <Button
                label={gt("Latest messages")}
                onPress={() => {
                  atEnd.current = true;
                  setBefore(undefined);
                }}
              />
            )}

            {shown.messages.length === 0 && before === undefined && (
              <Notice
                text={
                  room?.workerThreadId
                    ? gt(
                        "No messages yet. Worker results and proposed instructions will appear here.",
                      )
                    : gt("No messages yet. Mention a bot or send a message to begin.")
                }
              />
            )}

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
                  focusMessageId={replyFocus}
                  onRevealMessage={(id) =>
                    void revealReply(id).catch(() =>
                      setReplyStatus(gt("Original message is unavailable.")),
                    )
                  }
                  key={part.messages[0]?.id ?? "live"}
                  participantAvatars={avatars}
                  viewport={viewport}
                  onReply={
                    canCommand && command.online && !room?.archived
                      ? (message) => {
                          setBefore(undefined);
                          setReply(message);
                          const member = message.participantId
                            ? room?.members.find((m) => m.id === message.participantId)
                            : undefined;
                          if (
                            room &&
                            member &&
                            member.mode !== "paused" &&
                            !collaborationRecipients(room, mentions).includes(member.id)
                          ) {
                            insertMember(member);
                          }
                        }
                      : undefined
                  }
                  onStopMember={
                    canCommand && command.online && !command.busy && !room?.archived
                      ? (memberId) =>
                          void command.run({
                            kind: "stop",
                            roomId,
                            memberId,
                            requestId: uuidv4(),
                          })
                      : undefined
                  }
                  renderTurnAttention={(turn) => {
                    if (!turn.streamingMessage || !turn.participantId) return null;
                    const member = room?.members.find((m) => m.id === turn.participantId);
                    if (!member) return null;
                    return <RoomTurnAttention roomId={roomId} agent={member.agent} />;
                  }}
                  onInspect={() => {
                    atEnd.current = false;
                  }}
                  environmentId={env}
                  messages={collaborationTranscriptMessages(
                    part.messages,
                    env,
                    before === undefined && index === groups.length - 1
                      ? shown.liveReplies
                      : undefined,
                    shown.room.members,
                  )}
                  hideSourceLinks={hideWorkerLink}
                  onMention={(id) => {
                    const member = room?.members.find((m) => m.id === id);
                    if (member) insertMember(member);
                  }}
                />
              ),
            )}
          </>
        )}
      </ScreenScrollView>

      <View
        className="gap-2 px-3 pt-1.5"
        style={{ paddingBottom: bottom + COMPOSER_BOTTOM_GUTTER }}
      >
        {room ? (
          <View className="flex-row items-center gap-2">
            <View className="min-w-0 flex-1">
              <BotStatusStrip
                bots={room.members.map((member) => ({
                  id: member.id,
                  name: collaborationMemberLabel(member, room.members),
                  status: roomBotPresence(
                    member,
                    snapshot?.liveReplies?.some((reply) => reply.author.memberId === member.id) ??
                      false,
                  ),
                  avatar: (
                    <OpenClawAgentAvatar
                      avatar={avatars.get(member.id)}
                      name={member.name}
                      identity={member.agent.agentId}
                      size={18}
                    />
                  ),
                  selected: mentions.includes(member.id),
                  ...(canCompose &&
                    !command.busy &&
                    member.mode !== "paused" && {
                      mention: () => insertMember(member),
                    }),
                }))}
              />
            </View>
            {canCommand &&
            canStopCollaborationRoom(
              room,
              env,
              directory.data?.channel.stop === true,
              snapshot?.liveReplies ?? [],
            ) ? (
              <RoomStopButton env={env} roomId={room.id} />
            ) : null}
          </View>
        ) : null}
        {room &&
        (text.trim() || media.attachments.length > 0) &&
        collaborationRecipients(room, mentions).length === 0 ? (
          <Notice text={gt("No bot selected. This message will be saved as a room note.")} />
        ) : null}
        <Notice text={command.online ? command.error || media.error : gt("Environment offline")} />
        {trigger?.kind === "path" && mentionItems.length > 0 && (
          <ComposerPopoverAnchor>
            <ComposerCommandPopover
              items={mentionItems}
              triggerKind="path"
              isLoading={false}
              onSelect={(item) => {
                if (item.type !== "openclaw") return;
                const member = room?.members.find((entry) => entry.id === item.memberId);
                if (member) insertMember(member);
              }}
            />
          </ComposerPopoverAnchor>
        )}
        <ComposerSurface
          animateLayout={false}
          style={{
            borderRadius: chrome.borderRadius,
            borderCurve: "circular",
            overflow: "hidden",
            paddingVertical: chrome.paddingVertical,
          }}
        >
          {reply ? (
            <BotComposerReplyBar
              author={botMessageAuthorName(
                reply,
                gt("You", { $context: "author of the user's own message" }),
                gt("Assistant"),
              )}
              preview={summarizeBotQuoteText(reply, gt("Earlier message"))}
              onReveal={() =>
                void revealReply(reply.sourceMessageId ?? reply.id).catch(() =>
                  setReplyStatus(gt("Original message is unavailable.")),
                )
              }
              onCancel={() => setReply(null)}
            />
          ) : null}
          {room?.settings ? media.strip : null}
          <View className="flex-row items-center gap-1 pl-1 pr-1">
            {room?.settings ? media.attachButton : null}
            <ComposerEditor
              ref={editor}
              style={{ minHeight: 44, maxHeight: 112, flex: 1 }}
              contentInsetVertical={8}
              multiline
              value={text}
              context={records.length > 0 ? { version: 1, records } : undefined}
              selection={selection}
              accessibilityLabel={gt("Message bots")}
              placeholder={
                room?.archived
                  ? gt("Restore room to send messages…")
                  : gt("Message room or @mention a bot…")
              }
              editable={canCompose && !command.busy}
              onChangeText={(value) => {
                const referenced = new Set(
                  collectComposerContextReferences(value).map((entry) => entry.contextId),
                );
                setDraft({
                  draft: editCollaborationRoomDraft(draft, {
                    text: value,
                    mentionIds: draft?.mentionIds ?? [],
                    records: records.filter((entry) => referenced.has(entry.contextId)),
                    requestId: uuidv4(),
                  }),
                });
              }}
              onSelectionChange={setSelection}
              onSubmit={sendMessage}
            />
            {command.busy ? (
              <View className="size-11 items-center justify-center">
                <AppActivityIndicator
                  accessibilityLabel={gt("Sending…")}
                  colorClassName="accent-foreground-muted"
                />
              </View>
            ) : (
              <ComposerActionButton
                accessibilityLabel={gt("Send")}
                size={chrome.usesLargeControls ? "large" : "regular"}
                icon="arrow.up"
                variant="primary"
                disabled={!canCompose || media.busy || (!text.trim() && !media.attachments.length)}
                onPress={sendMessage}
              />
            )}
          </View>
        </ComposerSurface>
      </View>
    </KeyboardAvoidingView>
  );
}

export function ThreadCollaborationSheet({
  route,
}: StaticScreenProps<{
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}>) {
  const { environmentId: env, threadId } = route.params;
  const gt = useGT();
  const navigation = useNavigation();
  const directory = useMobileCollaborationDirectory(env);
  const channelNotice = useMobileChannelNotice(directory.data?.channel);
  const attachedRoom = findWorkerCollaborationRoom(directory.data?.rooms ?? [], threadId);
  const [createdRoomId, setCreatedRoomId] = useState<string | null>(null);
  const [selectedAgents, setSelectedAgents] = useState<CollaborationAgentRef[]>([]);
  const [requestId, setRequestId] = useState(uuidv4);
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);

  const activeRoomId = attachedRoom?.id ?? createdRoomId;
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={attachedRoom?.title ?? gt("Bot room")}
        actions={
          activeRoomId
            ? [
                {
                  accessibilityLabel: gt("Room settings"),
                  icon: "gearshape",
                  onPress: () => {
                    Keyboard.dismiss();
                    setSettingsOpen(true);
                  },
                },
              ]
            : undefined
        }
        onClose={() => navigation.goBack()}
      />
      <ScreenContent>
        {activeRoomId ? (
          <CollaborationRoomChatView
            key={JSON.stringify([env, activeRoomId])}
            env={env}
            roomId={activeRoomId}
            hideWorkerLink
          />
        ) : (
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerClassName="gap-3 px-4 py-4"
          >
            <AppText className="text-sm text-foreground-muted">
              {gt("Bots only respond when mentioned.")}
            </AppText>
            <Notice text={channelNotice || directory.error || command.error} />
            <CollaborationAgentPickerMobile
              env={env}
              selected={selectedAgents}
              disabled={command.busy || !canCommand}
              onChange={(next) => {
                setSelectedAgents(next);
                setRequestId(uuidv4());
              }}
            />
            <Button
              tone="primary"
              icon="person.2"
              label={gt("Start bot room")}
              loading={command.busy}
              disabled={
                !canCommand || !command.online || command.busy || selectedAgents.length === 0
              }
              onPress={() =>
                void command.run(
                  {
                    kind: "attach",
                    requestId,
                    threadId,
                    agents: selectedAgents,
                  },
                  (receipt) => {
                    setCreatedRoomId(receipt.roomId);
                    setSelectedAgents([]);
                    setRequestId(uuidv4());
                  },
                )
              }
            />
          </ScrollView>
        )}
      </ScreenContent>
      {settingsOpen && activeRoomId ? (
        <CollaborationRoomSettings
          env={env}
          roomId={activeRoomId}
          onClose={() => setSettingsOpen(false)}
          hideWorkerLink
        />
      ) : null}
    </View>
  );
}
