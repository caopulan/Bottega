import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  collaborationAgentKey,
  collaborationRoomDraft,
  defaultCollaborationRoomTitle,
  editCollaborationRoomDraft,
  findWorkerCollaborationRoom,
  collaborationMemberLabel,
  toggleCollaborationMentionIds,
  MAX_COLLABORATION_MEMBERS,
  partitionCollaborationProposals,
  resolveCollaborationMentions,
} from "@t3tools/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationMember,
  CollaborationMemberMode,
  CollaborationMessage,
  CollaborationProposal,
  CollaborationRoom,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { T, useGT, Var } from "gt-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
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
  useMobileMemberModeLabels,
  useMobileMemberStateLabels,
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
                <SymbolView name="robot" size={16} tintColorClassName="accent-foreground-muted" />
                <AppText numberOfLines={1} className="min-w-0 flex-1 text-sm font-t3-medium">
                  {entry.label}
                </AppText>
                {entry.hostLabel ? (
                  <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                    {entry.hostLabel}
                  </AppText>
                ) : null}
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

function MobileProposalCard(props: {
  readonly env: EnvironmentId;
  readonly proposal: CollaborationProposal;
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const { env, proposal, hideWorkerLink } = props;
  const gt = useGT();
  const navigation = useNavigation();
  const canDecide = useAtomValue(serverEnvironment.collaborationDecide.permissionAtom(env));
  const decide = useOpenClawCommand(env, serverEnvironment.collaborationDecide);
  const [requestId, setRequestId] = useState(uuidv4);
  const workerShell = useThreadShell({
    environmentId: env,
    threadId: proposal.workerThreadId,
  });
  const workerTitle = workerShell?.title?.trim() || proposal.workerThreadId;
  const shortId = proposal.workerThreadId.slice(0, 8);

  const submitDecision = (decision: "approve" | "reject") => {
    if (!canDecide) return;
    void decide.run(
      {
        roomId: proposal.roomId,
        requestId,
        proposalId: proposal.id,
        workerThreadId: proposal.workerThreadId,
        instruction: proposal.instruction,
        decision,
      },
      () => setRequestId(uuidv4()),
    );
  };

  return (
    <View className="gap-2 rounded-xl border border-border bg-background p-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
          <AppText className="text-xs font-t3-semibold text-warning-foreground">
            {gt("Awaiting your confirmation")}
          </AppText>
          <AppText className="text-xs font-t3-medium text-foreground">
            {proposal.memberName} → {workerTitle} (#{shortId})
          </AppText>
        </View>
        {!hideWorkerLink && (
          <Button
            tone="secondary"
            label={gt("Open worker")}
            onPress={() =>
              navigation.dispatch(
                StackActions.push("Thread", {
                  environmentId: env,
                  threadId: proposal.workerThreadId,
                }),
              )
            }
          />
        )}
      </View>

      <View className="gap-1 rounded-lg bg-subtle p-2.5">
        <AppText className="text-xs font-t3-medium text-foreground-muted">
          {gt("Instruction to run on worker")}
        </AppText>
        <AppText selectable className="text-xs text-foreground">
          {proposal.instruction}
        </AppText>
      </View>

      <AppText className="text-xs text-foreground-muted">
        <T>
          Starts a new turn on <Var>{workerTitle}</Var> only when you confirm.
        </T>
      </AppText>

      <Notice text={decide.error} />

      <View className="flex-row flex-wrap justify-end gap-2">
        <Button
          tone="secondary"
          label={gt("Reject")}
          disabled={!canDecide || !decide.online || decide.busy}
          onPress={() => submitDecision("reject")}
        />
        <Button
          tone="primary"
          icon="play"
          label={gt("Confirm & run turn")}
          loading={decide.busy}
          disabled={!canDecide || !decide.online || decide.busy}
          onPress={() => submitDecision("approve")}
        />
      </View>
    </View>
  );
}

function MobileCollaborationMessageRow(props: {
  readonly env: EnvironmentId;
  readonly message: CollaborationMessage;
  readonly members: readonly CollaborationMember[];
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const { env, message, members, hideWorkerLink } = props;
  const gt = useGT();
  const navigation = useNavigation();

  if (message.kind === "notice" || message.author.kind === "system") {
    return (
      <View className="items-center py-1">
        <AppText className="text-center text-xs text-foreground-muted">{message.text}</AppText>
      </View>
    );
  }

  if (message.kind === "worker-result") {
    const workerThreadId = message.author.kind === "worker" ? message.author.threadId : null;
    return (
      <View className="gap-2 rounded-xl border border-border bg-subtle p-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
            <SymbolView name="terminal" size={14} tintColorClassName="accent-foreground-muted" />
            <AppText numberOfLines={1} className="shrink font-t3-semibold text-xs">
              {message.author.name}
            </AppText>
            <AppText className="text-xs text-foreground-muted">
              · {gt("Worker result · Read-only")}
            </AppText>
          </View>
          {workerThreadId && !hideWorkerLink && (
            <Button
              tone="text"
              label={gt("Worker")}
              onPress={() =>
                navigation.dispatch(
                  StackActions.push("Thread", {
                    environmentId: env,
                    threadId: workerThreadId,
                  }),
                )
              }
            />
          )}
        </View>
        <AppText selectable className="text-xs text-foreground">
          {message.text}
        </AppText>
      </View>
    );
  }

  const mentionedNames = message.mentions
    .map((id) => members.find((member) => member.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  return (
    <View className="gap-1.5 rounded-xl border border-border bg-background p-3">
      <View className="flex-row flex-wrap items-center gap-1.5">
        {message.author.kind === "bot" && (
          <SymbolView name="robot" size={14} tintColorClassName="accent-foreground-muted" />
        )}
        <AppText className="text-xs font-t3-semibold text-foreground">
          {message.author.name}
        </AppText>
        {mentionedNames.map((name) => (
          <AppText key={name} className="text-xs text-foreground-muted">
            @{name}
          </AppText>
        ))}
      </View>
      <AppText selectable className="text-sm text-foreground">
        {message.text}
      </AppText>
    </View>
  );
}

function MobileMembersSection(props: {
  readonly env: EnvironmentId;
  readonly room: CollaborationRoom;
  readonly resolvedProposals: readonly CollaborationProposal[];
  readonly hideWorkerLink?: boolean | undefined;
}) {
  const { env, room, resolvedProposals, hideWorkerLink } = props;
  const gt = useGT();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const { environments } = useEnvironments();
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);
  const modeLabels = useMobileMemberModeLabels();
  const stateLabels = useMobileMemberStateLabels();

  const [adding, setAdding] = useState(false);
  const [newAgents, setNewAgents] = useState<CollaborationAgentRef[]>([]);
  const [addRequestId, setAddRequestId] = useState(uuidv4);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(room.title);
  const [showHistory, setShowHistory] = useState(false);

  const existingKeys = new Set(room.members.map((member) => collaborationAgentKey(member.agent)));
  const remainingSlots = Math.max(0, MAX_COLLABORATION_MEMBERS - room.members.length);
  const modes: readonly CollaborationMemberMode[] = ["mention", "follow", "silent", "paused"];

  return (
    <View className="gap-3">
      <View className="gap-2 rounded-xl border border-border p-3">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          {!hideWorkerLink && <AppText className="font-t3-semibold text-sm">{room.title}</AppText>}
          <View className="flex-row flex-wrap gap-2">
            {room.workerThreadId && !hideWorkerLink && (
              <Button
                label={gt("Open worker")}
                onPress={() =>
                  navigation.dispatch(
                    StackActions.push("Thread", {
                      environmentId: env,
                      threadId: room.workerThreadId!,
                    }),
                  )
                }
              />
            )}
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
            <View className="min-w-0 flex-1">
              <AppText numberOfLines={1} className="font-t3-medium text-sm">
                {collaborationMemberLabel(
                  member,
                  room.members,
                  environments.find((item) => item.environmentId === member.agent.environmentId)
                    ?.label,
                )}
              </AppText>
              <AppText className="text-xs text-foreground-muted">
                {stateLabels[member.state]} ·{" "}
                {member.sessionKey
                  ? gt("Independent session ready")
                  : gt("Session pending gateway bind")}
              </AppText>
            </View>
            <View className="flex-row items-center gap-1.5">
              {member.sessionKey &&
                environments.some((item) => item.environmentId === member.agent.environmentId) && (
                  <Button
                    label={gt("Session")}
                    onPress={() =>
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
                      })
                    }
                  />
                )}
              {canCommand && !room.archived && (
                <Button
                  tone="danger"
                  label={gt("Remove")}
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
              {modes.map((mode) => (
                <Button
                  key={mode}
                  tone={member.mode === mode ? "primary" : "secondary"}
                  label={modeLabels[mode]}
                  disabled={command.busy || !command.online}
                  onPress={() => {
                    if (member.mode === mode) return;
                    void command.run({
                      kind: "mode",
                      roomId: room.id,
                      memberId: member.id,
                      mode,
                    });
                  }}
                />
              ))}
            </View>
          )}
        </View>
      ))}

      {resolvedProposals.length > 0 && (
        <View className="gap-2">
          <Button
            tone="secondary"
            label={
              showHistory
                ? gt("Hide proposal history")
                : gt("Proposal history ({count})", { count: resolvedProposals.length })
            }
            onPress={() => setShowHistory(!showHistory)}
          />
          {showHistory &&
            resolvedProposals.map((proposal) => (
              <View key={proposal.id} className="gap-1 rounded-xl border border-border p-3">
                <AppText className="text-xs font-t3-medium">
                  {proposal.memberName} · {proposal.state}
                </AppText>
                <AppText selectable className="text-xs text-foreground-muted">
                  {proposal.instruction}
                </AppText>
                {proposal.detail ? <Notice text={proposal.detail} /> : null}
              </View>
            ))}
        </View>
      )}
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

  const suggestedTitle = defaultCollaborationRoomTitle(
    selectedEntries.map((entry) => entry.name),
    gt("Bot chat"),
  );
  const effectiveTitle = title.trim() || suggestedTitle;

  return (
    <View className="gap-3">
      <Notice
        text={gt(
          "Start a chat with one or multiple OpenClaw bots inside or outside a project. Single and multi-bot chats share the same room experience.",
        )}
      />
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

      <Notice text={channelNotice || command.error} />

      <Button
        tone="primary"
        icon="plus.bubble"
        label={gt("Create chat")}
        loading={command.busy}
        disabled={!canCommand || !command.online || command.busy || selectedAgents.length === 0}
        onPress={() =>
          void command.run(
            {
              kind: "create",
              requestId,
              title: effectiveTitle,
              projectId,
              agents: selectedAgents,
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
  const [tab, setTab] = useState<"chat" | "members">("chat");
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);

  const live = useEnvironmentQuery(
    serverEnvironment.collaborationRoom({
      environmentId: env,
      input: { roomId, limit: 60 },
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
  const room = snapshot?.room;

  const [draft, setDraft] = useAtom(collaborationRoomDraft(env, roomId));
  const text = draft?.text ?? "";
  const selectedMentionIds = draft?.mentionIds ?? [];
  const { environments } = useEnvironments();
  const canCommand = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const command = useOpenClawCommand(env, serverEnvironment.collaborationCommand);

  const proposals = partitionCollaborationProposals(snapshot?.proposals ?? []);
  const canCompose = Boolean(
    canCommand && command.online && room && !room.archived && !live.error && before === undefined,
  );

  const sendMessage = () => {
    const trimmed = text.trim();
    if (!canCompose || !room || !trimmed) return;
    const requestId = draft?.requestId ?? uuidv4();
    const mentions = resolveCollaborationMentions(trimmed, room.members, selectedMentionIds);
    void command.run(
      {
        kind: "send",
        roomId: room.id,
        requestId,
        text: trimmed,
        mentions,
      },
      () => {
        setDraft({ draft: null, expectedRequest: requestId });
        atEnd.current = true;
      },
    );
  };

  const toggleMention = (member: CollaborationMember) => {
    setDraft({
      draft: editCollaborationRoomDraft(draft, {
        text,
        mentionIds: toggleCollaborationMentionIds(selectedMentionIds, [member.id]),
        requestId: uuidv4(),
      }),
    });
  };

  return (
    <KeyboardAvoidingView behavior="padding" className="min-h-0 flex-1">
      {room && (
        <View
          className="flex-row flex-wrap items-center gap-2 px-4 pb-2"
          style={{ paddingTop: headerOverlap + 12 }}
        >
          <Button
            tone={tab === "chat" ? "primary" : "secondary"}
            label={gt("Discussion")}
            onPress={() => {
              atEnd.current = true;
              setTab("chat");
            }}
          />
          <Button
            tone={tab === "members" ? "primary" : "secondary"}
            label={gt("Bots ({count})", { count: room.members.length })}
            onPress={() => {
              atEnd.current = false;
              scroll.current?.scrollTo({ y: 0, animated: false });
              setTab("members");
            }}
          />
        </View>
      )}
      <ScreenScrollView
        ref={scroll}
        className="flex-1"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="never"
        contentContainerClassName="gap-3 px-4 pb-3"
        contentContainerStyle={{ paddingTop: (room ? 0 : headerOverlap) + 12 }}
        scrollIndicatorInsets={{ top: room ? 0 : headerOverlap }}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent: event }) => {
          atEnd.current =
            event.contentSize.height - event.layoutMeasurement.height - event.contentOffset.y < 80;
        }}
        onContentSizeChange={() => {
          if (atEnd.current && before === undefined && tab === "chat") {
            scroll.current?.scrollToEnd({ animated: false });
          }
        }}
      >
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

        {tab === "members" && room ? (
          <MobileMembersSection
            env={env}
            room={room}
            resolvedProposals={proposals.resolved}
            hideWorkerLink={hideWorkerLink}
          />
        ) : (
          shown && (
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
                          "No messages yet. Bots here will observe worker results and discuss next steps without running worker turns on their own.",
                        )
                      : gt("No messages yet. Mention a bot or send a message to begin.")
                  }
                />
              )}

              {shown.messages.map((message) => (
                <MobileCollaborationMessageRow
                  key={message.id}
                  env={env}
                  message={message}
                  members={room?.members ?? []}
                  hideWorkerLink={hideWorkerLink}
                />
              ))}

              {before === undefined &&
                proposals.pending.map((proposal) => (
                  <MobileProposalCard
                    key={proposal.id}
                    env={env}
                    proposal={proposal}
                    hideWorkerLink={hideWorkerLink}
                  />
                ))}
            </>
          )
        )}
      </ScreenScrollView>

      {tab === "chat" && (
        <View
          className="gap-2 px-3 pt-1.5"
          style={{ paddingBottom: bottom + COMPOSER_BOTTOM_GUTTER }}
        >
          <Notice text={command.online ? command.error : gt("Environment offline")} />
          {room && room.members.length > 0 && !room.archived && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-1.5 px-1"
            >
              {room.members.length > 1 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    selected:
                      room.members.some((m) => m.mode !== "paused" && m.mode !== "silent") &&
                      room.members
                        .filter((m) => m.mode !== "paused" && m.mode !== "silent")
                        .every((m) => selectedMentionIds.includes(m.id)),
                  }}
                  disabled={!canCompose || command.busy}
                  onPress={() => {
                    const wakeable = room.members
                      .filter((m) => m.mode !== "paused" && m.mode !== "silent")
                      .map((m) => m.id);
                    setDraft({
                      draft: editCollaborationRoomDraft(draft, {
                        text,
                        mentionIds: toggleCollaborationMentionIds(selectedMentionIds, wakeable),
                        requestId: uuidv4(),
                      }),
                    });
                  }}
                  className="items-center justify-center rounded-full border border-border bg-subtle px-2.5 py-1"
                  style={{ minHeight: 44, minWidth: 44 }}
                >
                  <AppText className="text-xs font-t3-medium text-foreground">@all</AppText>
                </Pressable>
              )}
              {room.members.map((member) => {
                const active = selectedMentionIds.includes(member.id);
                return (
                  <Pressable
                    key={member.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    disabled={!canCompose || command.busy || member.mode === "paused"}
                    onPress={() => toggleMention(member)}
                    style={{ minHeight: 44, minWidth: 44 }}
                    className={`items-center justify-center rounded-full border px-2.5 py-1 ${
                      active ? "border-primary bg-primary/15" : "border-border bg-subtle"
                    }`}
                  >
                    <AppText className="text-xs font-t3-medium text-foreground">
                      @
                      {collaborationMemberLabel(
                        member,
                        room.members,
                        environments.find(
                          (item) => item.environmentId === member.agent.environmentId,
                        )?.label,
                      )}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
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
            <View className="flex-row items-center gap-1 pl-4 pr-1">
              <AppTextInput
                appearance="plain"
                className="min-h-11 max-h-28 min-w-0 flex-1 py-2"
                multiline
                maxLength={32_000}
                value={text}
                accessibilityLabel={gt("Message bots")}
                placeholder={
                  room?.archived
                    ? gt("Restore room to send messages…")
                    : gt("Message room or @mention a bot…")
                }
                editable={canCompose && !command.busy}
                onChangeText={(value) => {
                  setDraft({
                    draft: editCollaborationRoomDraft(draft, {
                      text: value,
                      mentionIds: selectedMentionIds,
                      requestId: uuidv4(),
                    }),
                  });
                }}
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
                  disabled={!canCompose || !text.trim()}
                  onPress={sendMessage}
                />
              )}
            </View>
          </ComposerSurface>
        </View>
      )}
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

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={attachedRoom?.title ?? gt("Bot room")}
        onClose={() => navigation.goBack()}
      />
      <ScreenContent>
        {activeRoomId ? (
          <CollaborationRoomChatView
            key={activeRoomId}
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
              {gt(
                "Each bot joins in its own OpenClaw session, reads worker results in read-only mode, and can discuss or propose next instructions. A new worker turn runs only after you explicitly confirm it.",
              )}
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
    </View>
  );
}
