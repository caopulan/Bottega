import { roomBotPresence } from "@renaissancemind/client-runtime/botWork";
import { formatBotLink } from "@renaissancemind/shared/botLinks";
import { copyTextWithHaptic } from "../../../lib/copyTextWithHaptic";
import { useEffect } from "react";
import { useAtomQueryRunner } from "../../../state/use-atom-query-runner";
import {
  botMessageAuthorName,
  collaborationTranscriptMessages,
  summarizeBotQuoteText,
  type BotTimelineMessage,
} from "@renaissancemind/client-runtime/openClawTranscript";
import {
  acknowledgeRoomSend,
  canStopCollaborationRoom,
  collaborationAgentKey,
  collaborationMemberLabel,
  collaborationMemberRoleBadge,
  collaborationMentionIdsForDraft,
  collaborationRoomAvatars,
  collaborationRoomDraft,
  createCollaborationOptimisticSend,
  defaultCollaborationRoomTitle,
  editCollaborationRoomDraft,
  findWorkerCollaborationRoom,
  loadCollaborationEarlierHistory,
  loadCollaborationHistoryUntilMessage,
  MAX_COLLABORATION_MEMBERS,
  newCollaborationSettings,
  projectBotSelection,
  nativeProjectSessionInput,
  presentCollaborationRoom,
  roomDiscussionTimeline,
  roomMemberModeOptions,
  roomSendIdentity,
  type CollaborationHistoryState,
  type CollaborationOptimisticSend,
} from "@renaissancemind/client-runtime/collaboration";
import {
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@renaissancemind/client-runtime/state/runtime";
import { RoomMemberModel, RoomTurnAttention } from "./RoomActivity";
import {
  AuthPreviewOperateScope,
  collaborationRecipients,
  type CollaborationSettings,
} from "@renaissancemind/contracts";
import {
  RoomRepliesPicker,
  RoomSettingsSheet,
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
import { useBotTranscriptScroll } from "../openclaw/useBotTranscriptScroll";
import { useBotTranscriptViewport } from "../openclaw/useBotTranscriptViewport";
import { OpenClawTranscript } from "../openclaw/OpenClawTranscript";
import { useAtom, useAtomValue } from "@effect/atom-react";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationMemberMode,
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
import { ControlPill } from "../../../components/ui/ControlPill";
import { IconButton } from "../../../components/ui/IconButton";
import { Menu } from "../../../components/ui/Menu";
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
import { useAtomCommand } from "../../../state/use-atom-command";
import { useSelectWorkspaceDetail } from "../../layout/workspace/useSelectWorkspaceDetail";
import { ThreadHeader } from "../../threads/ThreadHeader";
import {
  ConnectionStatusBanner,
  HeaderStatusSubtitle,
} from "../../connection/ConnectionStatusBadge";
import { useRetryEnvironment } from "../../connection/useRetryEnvironment";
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
          accessibilityLabel={gt("Search bots")}
          placeholder={gt("Search bots…")}
          value={query}
          editable={!props.disabled}
          onChangeText={setQuery}
          className="rounded-lg border border-border px-3 py-2.5 text-foreground"
        />
      )}
      {props.selected.length > 0 && (
        <View className="flex-row items-center justify-end">
          <AppText className="text-xs text-foreground-muted">
            {gt("{count} selected", { count: props.selected.length })}
            {maxSelectable < MAX_COLLABORATION_MEMBERS ? ` / ${maxSelectable}` : ""}
          </AppText>
        </View>
      )}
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

      {room.members.map((member) => {
        const modeOptions = roomMemberModeOptions(
          {
            mention: gt("Active"),
            follow: gt("Follow"),
            silent: gt("Mention only"),
            paused: gt("Paused"),
          },
          member.mode,
        );
        const currentModeLabel =
          modeOptions.find((option) => option.value === member.mode)?.label ?? member.mode;
        return (
          <View
            key={member.id}
            className="flex-row items-center justify-between gap-2 rounded-xl border border-border px-3 py-2.5"
          >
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
              {canCommand && !room.archived ? (
                <Menu
                  accessibilityLabel={gt("Bot role")}
                  actions={modeOptions.map((option) => ({
                    id: option.value,
                    title: option.label,
                    state: option.value === member.mode ? "on" : "off",
                    attributes: { disabled: command.busy || !command.online },
                  }))}
                  onPressAction={({ nativeEvent }) => {
                    const nextMode = modeOptions.find(
                      (option) => option.value === nativeEvent.event,
                    )?.value;
                    if (nextMode && nextMode !== member.mode && !command.busy && command.online) {
                      void command.run({
                        kind: "mode",
                        roomId: room.id,
                        memberId: member.id,
                        mode: nextMode as CollaborationMemberMode,
                      });
                    }
                  }}
                >
                  <View className="min-h-9 flex-row items-center rounded-lg bg-surface px-2.5">
                    <AppText className="font-t3-medium text-xs">{currentModeLabel} ▾</AppText>
                  </View>
                </Menu>
              ) : (
                <AppText className="text-xs text-foreground-muted">{currentModeLabel}</AppText>
              )}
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
        );
      })}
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
  const { environments } = useEnvironments();
  const projects = useProjects().filter(
    (project) => project.environmentId === env && !project.isScratch,
  );
  const available = useMobileAvailableCollaborationAgents(env);
  const directory = useMobileCollaborationDirectory(env);
  const channelNotice = useMobileChannelNotice(directory.data?.channel);
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);

  const [projectId, setProjectId] = useState<ProjectId | null>(initialProjectId ?? null);
  const [selection, setSelection] = useState<CollaborationAgentRef[] | null>(null);
  const [requestId, setRequestId] = useState(uuidv4);

  const selectedProject =
    projectId !== null ? (projects.find((entry) => entry.id === projectId) ?? null) : null;
  const { selectedAgents, selectedEntries, singleProjectBotMode, singleProjectBot, canSubmit } =
    projectBotSelection(available, selection, projectId);
  const unavailable = !canSubmit || (singleProjectBotMode && !selectedProject);
  const directEnv = singleProjectBot?.environmentId ?? env;
  const canOperateDirect = useAtomValue(
    serverEnvironment.openClawOperate.permissionAtom(directEnv, { kind: "create" }),
  );
  const createDirect = useOpenClawCommand(directEnv, serverEnvironment.openClawOperate);
  const goDirect = useOpenClawNavigation(directEnv);
  const activeCommand = singleProjectBotMode ? createDirect : command;
  const activeAllowed = singleProjectBotMode ? canOperateDirect : canCommand;
  const projectHostLabel =
    environments.find((entry) => entry.environmentId === env)?.label?.trim() || undefined;

  const [customSettings, setSettings] = useState<CollaborationSettings | null>(null);
  const settings = newCollaborationSettings(selectedAgents, customSettings);
  const effectiveTitle = defaultCollaborationRoomTitle(
    selectedEntries.map((entry) => entry.name),
    gt("Bot room"),
  );

  if (available.length === 0) {
    return (
      <View className="gap-3">
        <CollaborationAgentPickerMobile
          env={env}
          selected={selectedAgents}
          disabled={activeCommand.busy}
          onChange={() => undefined}
        />
        <Notice text={activeCommand.error} />
      </View>
    );
  }

  return (
    <View className="gap-3">
      <CollaborationAgentPickerMobile
        env={env}
        selected={selectedAgents}
        disabled={activeCommand.busy}
        onChange={(next) => {
          setSelection(next);
          setRequestId(uuidv4());
        }}
      />

      {initialProjectId === undefined && projects.length > 0 && (
        <View className="gap-1.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {gt("Project scope")}
          </AppText>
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
      )}

      {directory.data?.roomControls && selectedEntries.length > 1 && (
        <View className="gap-1">
          <AppText className="text-xs font-t3-medium text-foreground-muted">
            {gt("Who replies")}
          </AppText>
          <RoomRepliesPicker
            members={selectedEntries}
            value={settings.replies}
            change={(replies) => {
              setSettings({ ...settings, replies });
              setRequestId(uuidv4());
            }}
          />
        </View>
      )}
      <Notice
        text={
          activeCommand.error ||
          (!singleProjectBotMode && selectedAgents.some((agent) => agent.environmentId === env)
            ? channelNotice
            : null)
        }
      />

      <Button
        tone="primary"
        icon={singleProjectBotMode ? "bubble.left" : "plus.bubble"}
        label={singleProjectBotMode ? gt("Start bot session") : gt("Create room")}
        loading={activeCommand.busy}
        disabled={!activeAllowed || !activeCommand.online || activeCommand.busy || unavailable}
        onPress={() => {
          if (singleProjectBot && selectedProject) {
            void createDirect.run(
              nativeProjectSessionInput(
                singleProjectBot,
                requestId,
                selectedProject,
                projectHostLabel,
              ),
              (receipt) => {
                goDirect({
                  view: "chat",
                  bindingId: singleProjectBot.bindingId,
                  agentId: singleProjectBot.agentId,
                  sessionKey: receipt.sessionKey,
                  ...(selectedProject?.title ? { title: selectedProject.title } : {}),
                });
              },
            );
            return;
          }
          void command.run(
            {
              kind: "create",
              requestId,
              title: effectiveTitle,
              autoTitle: true,
              projectId,
              agents: selectedAgents,
              ...(directory.data?.roomControls && { settings }),
            },
            (receipt) => {
              go({ view: "room", roomId: receipt.roomId, title: effectiveTitle });
            },
          );
        }}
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
  const appBarCommand = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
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
                  accessibilityLabel: gt("Copy link"),
                  icon: "link",
                  onPress: () =>
                    copyTextWithHaptic(
                      formatBotLink({ view: "room", environmentId: env, roomId }, displayTitle),
                    ),
                },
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
                <HeaderStatusSubtitle
                  connection={appBarCommand.connection}
                  contextSubtitle={subtitle}
                />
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

  const editor = useRef<ComposerEditorHandle>(null);
  const [reply, setReply] = useState<BotTimelineMessage | null>(null);
  const scopeKey = JSON.stringify([env, roomId]);

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 60, live: true },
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

  const snapshot = live.data;
  const presented = snapshot
    ? presentCollaborationRoom(snapshot, historyState, optimisticSends)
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
  const replyFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readHistoryPage = useAtomQueryRunner(serverEnvironment.collaborationRoom, {
    reportFailure: false,
    suspendOnWaiting: false,
  });
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- clean up in-flight history requests, highlight timers, and delivered attachment holds on unmount
  useEffect(
    () => () => {
      historyAbortRef.current?.abort();
      if (replyFocusTimerRef.current !== null) clearTimeout(replyFocusTimerRef.current);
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
          { environmentId: env, input: { roomId, before, limit: 60 } },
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
        scroll.markHistoryPrepend();
        historyRef.current = outcome.state;
        setHistoryState(outcome.state);
      }
    } else if (outcome.status === "failed") {
      setHistoryError(gt("Could not load earlier activity."));
    }
  };

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useBotTranscriptViewport(scrollRef);
  const scroll = useBotTranscriptScroll({
    scrollRef,
    viewport,
    scopeKey,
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
    if (replyFocusTimerRef.current !== null) clearTimeout(replyFocusTimerRef.current);
    setReplyFocus(id);
    replyFocusTimerRef.current = setTimeout(() => {
      setReplyFocus((current) => (current === id ? null : current));
    }, 2200);
  };

  const revealReply = async (id: string) => {
    if (shown?.messages.some((message) => message.id === id)) {
      scroll.stopFollowing();
      setReplyStatus(null);
      viewport.reveal(id);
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
          { environmentId: env, input: { roomId, before, limit: 60 } },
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
      scroll.markHistoryPrepend();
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
  const room = snapshot?.room;

  const [draft, setDraft] = useAtom(collaborationRoomDraft(env, roomId));
  const text = draft?.text ?? "";
  const records = draft?.records ?? [];
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const retryEnvironment = useRetryEnvironment();
  const executeCommand = useAtomCommand(serverEnvironment.collaborationCommand, {
    reportFailure: false,
  });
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
  const optimisticActiveSet = new Set(presented?.optimisticActiveMemberIds ?? []);
  const roomWorking = Boolean(
    room?.members.some((member) => member.state === "running") ||
    (snapshot?.liveReplies?.length ?? 0) > 0 ||
    optimisticActiveSet.size > 0,
  );
  const media = useOpenClawAttachments(
    env,
    roomId,
    !!room?.settings && canCommand && command.online && !room.archived,
  );

  const canCompose = Boolean(canCommand && command.online && room && !room.archived && !live.error);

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
    if (!canCompose || !room || member.mode === "paused") return;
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
      acknowledgeRoomSend(scopeKey, entry.requestId);
      setOptimisticSends((previous) =>
        previous.map((item) =>
          item.requestId === entry.requestId ? { ...item, status: "sent", error: null } : item,
        ),
      );
      if (room) {
        void donateCollaborationRoomShareSuggestion({
          environmentId: env,
          roomId: room.id,
          title: room.title,
        }).catch(() => undefined);
      }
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

  const sendMessage = () => {
    const trimmed = openClawComposerText(text).trim();
    const currentSnapshot = live.data;
    if (
      !canCompose ||
      !room ||
      !currentSnapshot ||
      (!trimmed && !media.attachments.length) ||
      media.busy
    )
      return;
    const replyToId = reply?.sourceMessageId ?? reply?.id;
    const requestId = roomSendIdentity(
      scopeKey,
      {
        body: trimmed,
        revision: room.settingsVersion,
        mentions,
        uploads: media.attachments,
        quote: replyToId,
      },
      uuidv4,
    );
    const taken = media.take();
    attachmentReleasesRef.current[requestId] = {
      sent: false,
      release: taken.release,
    };
    const replyPreview = reply ? summarizeBotQuoteText(reply, gt("Earlier message")) : undefined;
    const draftRequest = draft?.requestId;
    setReply(null);
    setDraft({
      draft: null,
      ...(draftRequest ? { expectedRequest: draftRequest } : {}),
    });
    setSelection({ start: 0, end: 0 });
    const baselineMaxOrdinal = currentSnapshot.messages.reduce(
      (highest, message) => Math.max(highest, message.ordinal),
      0,
    );
    const entry = createCollaborationOptimisticSend({
      requestId,
      roomId: room.id,
      text: trimmed,
      mentions,
      attachments: taken.attachments,
      replyToId,
      replyPreview,
      expectedSettingsVersion: room.settingsVersion,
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

  return (
    <KeyboardAvoidingView
      automaticOffset
      enabled={Platform.OS === "ios"}
      behavior="padding"
      className="min-h-0 flex-1"
    >
      <View className="relative min-h-0 flex-1">
        <ScreenScrollView
          ref={scrollRef}
          className="flex-1"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          contentContainerClassName="gap-3 px-4 pb-3"
          contentContainerStyle={{ paddingTop: headerOverlap + 12 }}
          scrollIndicatorInsets={{ top: headerOverlap }}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          scrollEventThrottle={16}
          onScrollBeginDrag={scroll.onScrollBeginDrag}
          onScrollEndDrag={scroll.onScrollEndDrag}
          onScroll={scroll.onScroll}
          onLayout={scroll.onLayout}
          onContentSizeChange={scroll.onContentSizeChange}
        >
          <Notice text={replyStatus} />
          <Notice text={channelNotice} />

          {!shown && live.isPending ? (
            <Loading error={live.error} retry={live.refresh} />
          ) : live.error ? (
            <Notice text={live.error} />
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
              {shown.messages.length === 0 && !roomWorking && (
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

              {groups.map((part, index) => {
                if (part.kind === "proposal") {
                  return (
                    <WorkerProposal
                      key={part.proposal.id}
                      env={env}
                      proposal={part.proposal}
                      canDecide={!room?.archived}
                    />
                  );
                }
                const nextPart = groups[index + 1];
                const groupKey =
                  nextPart?.kind === "proposal" ? `before:${nextPart.proposal.id}` : "tail";
                return (
                  <OpenClawTranscript
                    focusMessageId={replyFocus}
                    quoteMessages={allQuoteMessages}
                    onRevealMessage={(id) =>
                      void revealReply(id).catch(() =>
                        setReplyStatus(gt("Original message is unavailable.")),
                      )
                    }
                    onRetryMessage={retryOptimisticSend}
                    onDismissMessage={dismissOptimisticSend}
                    key={groupKey}
                    participantAvatars={avatars}
                    viewport={viewport}
                    onReply={
                      canCommand && command.online && !room?.archived
                        ? (message) => {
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
                            } else {
                              editor.current?.focus();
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
                      const liveReply = shown.liveReplies?.find(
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
                    environmentId={env}
                    messages={collaborationTranscriptMessages(
                      part.messages,
                      env,
                      index === groups.length - 1 ? shown.liveReplies : undefined,
                      shown.room.members,
                      presented?.optimisticMeta,
                      shown.room.id,
                    )}
                    hideSourceLinks={hideWorkerLink}
                    onMention={(id) => {
                      const member = room?.members.find((m) => m.id === id);
                      if (member) insertMember(member);
                    }}
                  />
                );
              })}
            </>
          )}
        </ScreenScrollView>
        {shown && (loadingEarlier || historyError) ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 items-center px-4"
            style={{ top: headerOverlap + 8 }}
          >
            {loadingEarlier ? (
              <View
                pointerEvents="none"
                className="flex-row items-center gap-1.5 rounded-full border border-border bg-grouped-card px-3 py-1.5 shadow-sm"
              >
                <AppActivityIndicator
                  size="small"
                  accessibilityLabel={gt("Loading…")}
                  colorClassName="accent-foreground-muted"
                />
                <AppText className="text-xs text-foreground-muted">{gt("Loading…")}</AppText>
              </View>
            ) : historyError ? (
              <View className="flex-row flex-wrap items-center justify-center gap-2 rounded-2xl border border-border bg-grouped-card px-3 py-1.5 shadow-sm">
                <AppText className="text-xs text-danger-foreground">{historyError}</AppText>
                <Button
                  size="compact"
                  tone="secondary"
                  label={gt("Retry")}
                  onPress={() => void loadEarlier()}
                />
              </View>
            ) : null}
          </View>
        ) : null}
        {scroll.showScrollToEnd ? (
          <View pointerEvents="box-none" className="absolute inset-x-0 bottom-2 items-center">
            <ControlPill
              accessibilityLabel={gt("Scroll to end")}
              icon={{ ios: "chevron.down", android: "keyboard_arrow_down" }}
              label={roomWorking ? gt("Working…") : undefined}
              variant={roomWorking ? "pill" : "circle"}
              className="border border-border bg-grouped-card shadow-sm"
              onPress={() => scroll.scrollToEnd(true)}
            />
          </View>
        ) : null}
      </View>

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
                    (snapshot?.liveReplies?.some((reply) => reply.author.memberId === member.id) ??
                      false) ||
                      optimisticActiveSet.has(member.id),
                  ),
                  roleLabel: collaborationMemberRoleBadge(room, member, {
                    lead: gt("Lead"),
                    follow: gt("Follow"),
                    silent: gt("Mention only"),
                  }),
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
        {command.online ? (
          <Notice text={command.error || media.error} />
        ) : (
          <ConnectionStatusBanner
            connection={command.connection}
            onRetry={() => void retryEnvironment(env)}
          />
        )}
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
              editable={canCompose}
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
            <ComposerActionButton
              accessibilityLabel={gt("Send")}
              size={chrome.usesLargeControls ? "large" : "regular"}
              icon="arrow.up"
              variant="primary"
              disabled={!canCompose || media.busy || (!text.trim() && !media.attachments.length)}
              onPress={sendMessage}
            />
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
  const available = useMobileAvailableCollaborationAgents(env);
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
            <Notice
              text={
                directory.error ||
                command.error ||
                (available.length > 0 && selectedAgents.some((agent) => agent.environmentId === env)
                  ? channelNotice
                  : null)
              }
            />
            <CollaborationAgentPickerMobile
              env={env}
              selected={selectedAgents}
              disabled={command.busy || !canCommand}
              onChange={(next) => {
                setSelectedAgents(next);
                setRequestId(uuidv4());
              }}
            />
            {available.length > 0 && (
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
            )}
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
