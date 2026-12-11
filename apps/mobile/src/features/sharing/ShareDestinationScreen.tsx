import {
  collaborationRoomAvatars,
  filterCollaborationRooms,
} from "@renaissancemind/client-runtime/collaboration";
import {
  openClawDirectoryRows,
  openClawEnvironmentLabel,
} from "@renaissancemind/client-runtime/openClawChat";
import {
  offersOpenClawBots,
  type EnvironmentId,
  type OpenClawAgentAvatar as OpenClawAgentAvatarData,
} from "@renaissancemind/contracts";
import {
  useNavigation,
  useNavigationState,
  type StaticScreenProps,
} from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { BotHostIcon } from "../bots/BotHostIcon";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { RowPressable } from "../../components/ui/RowPressable";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useContentBottomInset } from "../../components/ui/useBarInset";
import { formatBytes } from "../../lib/formatBytes";
import { useProjects, useServerConfigs, useVisibleThreadShells } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { BotSessionAvatars } from "../bots/BotSessionAvatars";
import {
  useMobileAvailableCollaborationAgents,
  useMobileCollaborationDirectory,
} from "../bots/collaboration/shared";
import { OpenClawAgentAvatar } from "../bots/openclaw/OpenClawAgentAvatar";
import { openNewSessionPickerForShare } from "./deliverIncomingShare";
import type { IncomingShareDraft } from "./incoming-share-model";
import {
  deliverIncomingShare,
  discardIncomingShare,
  useIncomingShare,
} from "./IncomingShareProvider";
import {
  matchesShareSearchQuery,
  resolveActiveWorkspaceShareTarget,
  shareDestinationKey,
  type ShareDestinationChoice,
} from "./share-destination-model";

type ShareDestinationParams = {
  readonly incomingShareId?: string | string[];
};

const MAX_RECENT_THREADS = 8;

function SharePreviewCard({ share }: { readonly share: IncomingShareDraft }) {
  const gt = useGT();
  const images = share.attachments.filter((attachment) => attachment.type === "image");
  const files = share.attachments.filter((attachment) => attachment.type === "file");
  const text = share.text.trim();
  const previewImages = images.slice(0, 4);
  const extraImageCount = Math.max(0, images.length - previewImages.length);

  return (
    <View className="gap-2.5 rounded-2xl border border-border-subtle bg-grouped-card p-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <AppText className="text-xs font-t3-semibold text-foreground-muted">
          {share.attachments.length === 0
            ? gt("Shared text")
            : images.length > 0 && files.length === 0
              ? gt("{count, plural, one {{count} image} other {{count} images}}", {
                  count: images.length,
                })
              : gt("{count, plural, one {{count} attachment} other {{count} attachments}}", {
                  count: share.attachments.length,
                })}
        </AppText>
      </View>

      {previewImages.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row items-center gap-2"
        >
          {previewImages.map((image) => (
            <View
              key={image.id}
              className="size-14 overflow-hidden rounded-xl border border-border-subtle bg-subtle"
            >
              <Image source={{ uri: image.previewUri }} className="size-full" contentFit="cover" />
            </View>
          ))}
          {extraImageCount > 0 ? (
            <View className="size-14 items-center justify-center rounded-xl border border-border-subtle bg-subtle">
              <AppText className="text-xs font-t3-semibold text-foreground-muted">
                +{extraImageCount}
              </AppText>
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      {files.length > 0 ? (
        <View className="gap-1.5">
          {files.slice(0, 3).map((file) => (
            <View
              key={file.id}
              className="flex-row items-center gap-2 rounded-xl bg-subtle px-2.5 py-2"
            >
              <SymbolView name="doc" size={15} tintColorClassName="accent-foreground-muted" />
              <AppText numberOfLines={1} className="min-w-0 flex-1 text-xs font-t3-medium">
                {file.name}
              </AppText>
              <AppText className="text-xs text-foreground-muted">
                {formatBytes(file.sizeBytes)}
              </AppText>
            </View>
          ))}
          {files.length > 3 ? (
            <AppText className="text-xs text-foreground-muted">
              {gt("+{count} more files", { count: files.length - 3 })}
            </AppText>
          ) : null}
        </View>
      ) : null}

      {text ? (
        <AppText numberOfLines={2} className="text-sm text-foreground">
          {text}
        </AppText>
      ) : null}
    </View>
  );
}

function SectionHeading({ title }: { readonly title: string }) {
  return (
    <AppText className="px-1 pt-2 text-xs font-t3-semibold text-foreground-muted">{title}</AppText>
  );
}

type BotHost = { env: EnvironmentId; label: string };

function DestinationRow({
  leading,
  title,
  botHost,
  subtitle,
  badge,
  disabled,
  onPress,
}: {
  readonly leading: React.ReactNode;
  readonly title: string;
  readonly botHost?: BotHost | undefined;
  readonly subtitle?: string | undefined;
  readonly badge?: string | undefined;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={[title, botHost?.label, subtitle].filter(Boolean).join(", ")}
      disabled={disabled}
      onPress={onPress}
      className="min-h-[52px] flex-row items-center gap-3 rounded-xl px-3 py-2"
    >
      <View className="size-8 items-center justify-center">{leading}</View>
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          <AppText
            numberOfLines={1}
            className="min-w-0 shrink text-sm font-t3-medium text-foreground"
          >
            {title}
          </AppText>
          {botHost && <BotHostIcon {...botHost} />}
        </View>
        {subtitle ? (
          <AppText numberOfLines={1} className="text-xs text-foreground-muted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {badge ? (
        <View className="rounded-full bg-subtle px-2 py-0.5">
          <AppText className="text-xs font-t3-medium text-foreground-muted">{badge}</AppText>
        </View>
      ) : null}
      <SymbolView name="chevron.right" size={12} tintColorClassName="accent-foreground-muted" />
    </RowPressable>
  );
}

function EnvironmentBotTargets({
  env,
  environmentLabel,
  query,
  excludeKey,
  disabled,
  onSelect,
}: {
  readonly env: EnvironmentId;
  readonly environmentLabel?: string | undefined;
  readonly query: string;
  readonly excludeKey: string | null;
  readonly disabled: boolean;
  readonly onSelect: (choice: ShareDestinationChoice) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const { data: openClawDirectory } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const collaborationDirectory = useMobileCollaborationDirectory(env);
  const availableCollaborationAgents = useMobileAvailableCollaborationAgents(env);
  const agentAvatars = new Map(availableCollaborationAgents.map((agent) => [agent.key, agent]));

  const bindingId = openClawDirectory?.bindingId;
  const openClawAgents =
    bindingId && openClawDirectory
      ? openClawDirectoryRows(openClawDirectory.agents, "").filter((agent) => {
          const key = shareDestinationKey({
            kind: "openclaw",
            environmentId: env,
            bindingId,
            agentId: agent.agentId,
            sessionKey: agent.sessionKey,
          });
          if (key === excludeKey) return false;
          return matchesShareSearchQuery(query, [agent.label, agent.agentId, environmentLabel]);
        })
      : [];

  const rooms =
    collaborationDirectory.supported && collaborationDirectory.data
      ? filterCollaborationRooms(collaborationDirectory.data.rooms, {
          query: "",
          archived: false,
          projectId: "all",
        }).filter((room) => {
          if (room.workerThreadId !== null && !query.trim()) return false;
          const key = shareDestinationKey({
            kind: "room",
            environmentId: env,
            roomId: room.id,
          });
          if (key === excludeKey) return false;
          const project = room.projectId
            ? projects.find(
                (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
              )
            : null;
          return matchesShareSearchQuery(query, [room.title, project?.title, environmentLabel]);
        })
      : [];

  if (openClawAgents.length === 0 && rooms.length === 0) return null;
  const botHost = environmentLabel ? { env, label: environmentLabel } : undefined;

  const statusLabels = {
    needs_you: gt("Needs you"),
    running: gt("Running"),
    failed: gt("Failed"),
    unread: gt("New message"),
  };

  return (
    <>
      {bindingId
        ? openClawAgents.map((agent) => {
            return (
              <DestinationRow
                key={`bot:${env}:${bindingId}:${agent.agentId}`}
                leading={
                  <OpenClawAgentAvatar
                    avatar={agent.avatar}
                    name={agent.name}
                    identity={agent.agentId}
                    size={28}
                  />
                }
                title={agent.label}
                botHost={botHost}
                subtitle={agent.status ? statusLabels[agent.status] : gt("Bot")}
                disabled={disabled}
                onPress={() =>
                  onSelect({
                    kind: "openclaw",
                    environmentId: env,
                    bindingId,
                    agentId: agent.agentId,
                    sessionKey: agent.sessionKey,
                    title: agent.label,
                    avatar: agent.avatar,
                  })
                }
              />
            );
          })
        : null}

      {rooms.map((room) => {
        const avatars = collaborationRoomAvatars(room, agentAvatars);
        const project = room.projectId
          ? projects.find(
              (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
            )
          : null;
        const subtitle = [
          project?.title,
          gt("{count, plural, one {{count} bot} other {{count} bots}}", {
            count: room.members.length,
          }),
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <DestinationRow
            key={`room:${env}:${room.id}`}
            leading={<BotSessionAvatars avatars={avatars} size={avatars.length > 1 ? 15 : 26} />}
            title={room.title}
            botHost={botHost}
            subtitle={subtitle}
            disabled={disabled}
            onPress={() =>
              onSelect({
                kind: "room",
                environmentId: env,
                roomId: room.id,
                title: room.title,
              })
            }
          />
        );
      })}
    </>
  );
}

function CurrentOpenClawBotRow({
  env,
  bindingId,
  agentId,
  sessionKey,
  fallbackTitle,
  botHost,
  disabled,
  onSelect,
}: {
  readonly env: EnvironmentId;
  readonly bindingId: string;
  readonly agentId: string;
  readonly sessionKey: string;
  readonly fallbackTitle?: string | undefined;
  readonly botHost?: BotHost | undefined;
  readonly disabled: boolean;
  readonly onSelect: (choice: ShareDestinationChoice) => void;
}) {
  const gt = useGT();
  const { data } = useEnvironmentQuery(
    serverEnvironment.openClawDirectory({ environmentId: env, input: {} }),
  );
  const agent = data?.agents.find((candidate) => candidate.id === agentId);
  const title = fallbackTitle ?? agent?.name ?? agentId;
  const avatar: OpenClawAgentAvatarData | undefined = agent?.avatar;

  return (
    <DestinationRow
      leading={<OpenClawAgentAvatar avatar={avatar} name={title} identity={agentId} size={28} />}
      title={title}
      botHost={botHost}
      subtitle={gt("Bot")}
      badge={gt("Current")}
      disabled={disabled}
      onPress={() =>
        onSelect({
          kind: "openclaw",
          environmentId: env,
          bindingId,
          agentId,
          sessionKey,
          title,
          avatar,
        })
      }
    />
  );
}

export function ShareDestinationScreen({ route }: StaticScreenProps<ShareDestinationParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const bottomInset = useContentBottomInset() + 24;
  const { getShare, pendingShare } = useIncomingShare();
  const routeShareId = Array.isArray(route.params?.incomingShareId)
    ? route.params.incomingShareId[0]
    : route.params?.incomingShareId;
  const share = (routeShareId ? getShare(routeShareId) : null) ?? pendingShare;

  const [query, setQuery] = useState("");
  const [delivering, setDelivering] = useState(false);

  const configs = useServerConfigs();
  const { environments } = useEnvironments();
  const projects = useProjects();
  const threads = useVisibleThreadShells();

  const activeTarget = useNavigationState((state) =>
    resolveActiveWorkspaceShareTarget(state.routes.slice(0, state.index + 1)),
  );

  const botEnvironments = environments.filter((env) =>
    offersOpenClawBots(configs.get(env.environmentId)),
  );
  const environmentLabelFor = (envId: EnvironmentId): string | undefined => {
    if (environments.length <= 1) return undefined;
    const match = environments.find((env) => env.environmentId === envId);
    return match ? openClawEnvironmentLabel(match, environments) : undefined;
  };

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );

  const activeTargetKey = activeTarget ? shareDestinationKey(activeTarget) : null;
  const activeHostLabel = activeTarget
    ? environmentLabelFor(activeTarget.environmentId)
    : undefined;
  const activeBotHost =
    activeTarget && activeHostLabel
      ? { env: activeTarget.environmentId, label: activeHostLabel }
      : undefined;
  const activeThread =
    activeTarget?.kind === "thread"
      ? threads.find(
          (thread) =>
            thread.environmentId === activeTarget.environmentId &&
            thread.id === activeTarget.threadId,
        )
      : null;

  const searching = query.trim().length > 0;
  const filteredThreads = [...threads]
    .filter((thread) => thread.archivedAt === null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .filter((thread) => {
      if (
        !searching &&
        activeTargetKey ===
          shareDestinationKey({
            kind: "thread",
            environmentId: thread.environmentId,
            threadId: thread.id,
          })
      ) {
        return false;
      }
      const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
      return matchesShareSearchQuery(query, [
        thread.title,
        project?.title,
        environmentLabelFor(thread.environmentId),
      ]);
    });
  const shownThreads = searching ? filteredThreads : filteredThreads.slice(0, MAX_RECENT_THREADS);

  const matchingProjects = searching
    ? projects.filter((project) =>
        matchesShareSearchQuery(query, [project.title, environmentLabelFor(project.environmentId)]),
      )
    : [];

  const handleCancel = () => {
    if (delivering) return;
    if (share) {
      void discardIncomingShare(share.id).catch(() => undefined);
    }
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  const handleSelect = async (choice: ShareDestinationChoice) => {
    if (!share || delivering) return;
    setDelivering(true);
    void Haptics.selectionAsync().catch(() => undefined);
    try {
      await deliverIncomingShare(share.id, choice);
    } catch (error) {
      setDelivering(false);
      Dialog.alert(
        gt("Could not import shared content"),
        error instanceof Error ? error.message : gt("An error occurred."),
      );
    }
  };

  const handleNewSession = () => {
    if (!share || delivering) return;
    void Haptics.selectionAsync().catch(() => undefined);
    openNewSessionPickerForShare(share.id);
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader title={gt("Send to")} onCancel={handleCancel} dismissDisabled={delivering} />

      {!share ? (
        <View className="flex-1 items-center justify-center gap-3 px-6">
          <AppText className="text-center text-sm text-foreground-muted">
            {gt("The shared content is no longer available.")}
          </AppText>
        </View>
      ) : (
        <ScreenScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-3 px-4 pt-3"
          contentContainerStyle={{ paddingBottom: bottomInset }}
        >
          <SharePreviewCard share={share} />

          <View className="flex-row items-center gap-2 rounded-xl border border-border-subtle bg-grouped-card px-3 py-2">
            <SymbolView
              name="magnifyingglass"
              size={15}
              tintColorClassName="accent-foreground-muted"
            />
            <AppTextInput
              accessibilityLabel={gt("Search bots, sessions, or projects")}
              placeholder={gt("Search bots, sessions, or projects")}
              value={query}
              onChangeText={setQuery}
              editable={!delivering}
              className="min-w-0 flex-1 text-base text-foreground"
            />
            {query.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt("Clear search")}
                onPress={() => setQuery("")}
                className="p-1"
              >
                <SymbolView
                  name="xmark.circle.fill"
                  size={16}
                  tintColorClassName="accent-foreground-muted"
                />
              </Pressable>
            ) : null}
          </View>

          {delivering ? (
            <View className="flex-row items-center justify-center gap-2 py-2">
              <AppActivityIndicator size="small" colorClassName="accent-foreground-muted" />
              <AppText className="text-xs text-foreground-muted">{gt("Preparing draft…")}</AppText>
            </View>
          ) : null}

          {!searching && activeTarget ? (
            <View className="gap-1">
              <SectionHeading title={gt("Current conversation")} />
              <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
                {activeTarget.kind === "openclaw" ? (
                  <CurrentOpenClawBotRow
                    env={activeTarget.environmentId}
                    bindingId={activeTarget.bindingId}
                    agentId={activeTarget.agentId}
                    sessionKey={activeTarget.sessionKey}
                    fallbackTitle={activeTarget.title}
                    botHost={activeBotHost}
                    disabled={delivering}
                    onSelect={(choice) => void handleSelect(choice)}
                  />
                ) : activeTarget.kind === "room" ? (
                  <DestinationRow
                    leading={
                      <SymbolView
                        name="bubble.left.and.bubble.right"
                        size={20}
                        tintColorClassName="accent-foreground"
                      />
                    }
                    title={activeTarget.title ?? gt("Bot room")}
                    botHost={activeBotHost}
                    subtitle={gt("Bot room")}
                    badge={gt("Current")}
                    disabled={delivering}
                    onPress={() =>
                      void handleSelect({
                        kind: "room",
                        environmentId: activeTarget.environmentId,
                        roomId: activeTarget.roomId,
                        title: activeTarget.title ?? gt("Bot room"),
                      })
                    }
                  />
                ) : activeThread ? (
                  (() => {
                    const activeProject = projectByKey.get(
                      `${activeThread.environmentId}:${activeThread.projectId}`,
                    );
                    return (
                      <DestinationRow
                        leading={
                          <ProjectFavicon
                            environmentId={activeThread.environmentId}
                            projectTitle={activeProject?.title ?? ""}
                            workspaceRoot={activeProject?.workspaceRoot}
                            faviconPath={activeProject?.faviconPath}
                            projectIcon={activeProject?.projectIcon}
                            size={24}
                          />
                        }
                        title={activeThread.title || gt("Untitled session")}
                        subtitle={[
                          activeProject?.title,
                          environmentLabelFor(activeThread.environmentId),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        badge={gt("Current")}
                        disabled={delivering}
                        onPress={() =>
                          void handleSelect({
                            kind: "thread",
                            environmentId: activeThread.environmentId,
                            threadId: activeThread.id,
                            title: activeThread.title,
                          })
                        }
                      />
                    );
                  })()
                ) : null}
              </View>
            </View>
          ) : null}

          {botEnvironments.length > 0 ? (
            <View className="gap-1">
              <SectionHeading title={gt("Bots")} />
              <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
                {botEnvironments.map((env) => (
                  <EnvironmentBotTargets
                    key={env.environmentId}
                    env={env.environmentId}
                    environmentLabel={
                      botEnvironments.length > 1
                        ? openClawEnvironmentLabel(env, botEnvironments)
                        : undefined
                    }
                    query={query}
                    excludeKey={searching ? null : activeTargetKey}
                    disabled={delivering}
                    onSelect={(choice) => void handleSelect(choice)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {shownThreads.length > 0 ? (
            <View className="gap-1">
              <SectionHeading title={gt("Sessions")} />
              <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
                {shownThreads.map((thread) => {
                  const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
                  const subtitle = [project?.title, environmentLabelFor(thread.environmentId)]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <DestinationRow
                      key={`thread:${thread.environmentId}:${thread.id}`}
                      leading={
                        <ProjectFavicon
                          environmentId={thread.environmentId}
                          projectTitle={project?.title ?? ""}
                          workspaceRoot={project?.workspaceRoot}
                          faviconPath={project?.faviconPath}
                          projectIcon={project?.projectIcon}
                          size={24}
                        />
                      }
                      title={thread.title || gt("Untitled session")}
                      subtitle={subtitle}
                      disabled={delivering}
                      onPress={() =>
                        void handleSelect({
                          kind: "thread",
                          environmentId: thread.environmentId,
                          threadId: thread.id,
                          title: thread.title,
                        })
                      }
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          <View className="gap-1">
            <SectionHeading
              title={gt("New session", {
                $context: "section heading for starting a new session from shared content",
              })}
            />
            <View className="overflow-hidden rounded-2xl border border-border-subtle bg-grouped-card">
              <DestinationRow
                leading={
                  <SymbolView name="plus.bubble" size={22} tintColorClassName="accent-foreground" />
                }
                title={gt("Start a new session…")}
                subtitle={gt("Choose a project and start a fresh thread")}
                disabled={delivering}
                onPress={handleNewSession}
              />
              {matchingProjects.map((project) => (
                <DestinationRow
                  key={`project:${project.environmentId}:${project.id}`}
                  leading={
                    <ProjectFavicon
                      environmentId={project.environmentId}
                      projectTitle={project.title}
                      workspaceRoot={project.workspaceRoot}
                      faviconPath={project.faviconPath}
                      projectIcon={project.projectIcon}
                      size={24}
                    />
                  }
                  title={project.title}
                  subtitle={environmentLabelFor(project.environmentId)}
                  disabled={delivering}
                  onPress={() =>
                    void handleSelect({
                      kind: "project",
                      environmentId: project.environmentId,
                      projectId: project.id,
                      title: project.title,
                    })
                  }
                />
              ))}
            </View>
          </View>
        </ScreenScrollView>
      )}
    </View>
  );
}
