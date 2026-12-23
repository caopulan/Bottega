import type { CollaborationSettings } from "@renaissancemind/contracts";
import { RoomReplyPicker } from "./RoomControls";
import {
  collaborationRoomAvatars,
  newCollaborationSettings,
  projectBotSelection,
  nativeProjectSessionInput,
  collaborationRoomRunning,
  defaultCollaborationRoomTitle,
  filterCollaborationRooms,
} from "@renaissancemind/client-runtime/collaboration";
import { sidebarStatusHasFlow } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import type {
  CollaborationAgentRef,
  CollaborationRoom,
  EnvironmentId,
  ProjectId,
} from "@renaissancemind/contracts";
import { Link, useMatch, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon, CircleDashedIcon, MessagesSquareIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { cn, randomUUID } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { textDirection } from "~/textDirection";
import { readLocalApi } from "~/localApi";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { settlePromise } from "@renaissancemind/client-runtime/state/runtime";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import {
  SidebarRelativeTimeLabel,
  sidebarSessionSurfaceClassName,
} from "../../sidebar/SidebarSessionRowVisuals";
import { useSidebarMobile } from "../../ui/sidebar";
import { BotSelect } from "../BotSelect";
import { BotSessionAvatars } from "../BotSessionAvatars";
import { BotHostIcon } from "../BotHostIcon";
import { agentSearch, ClawNotice, useClawMutation } from "../openclaw/shared";
import { CollaborationAgentPicker } from "./CollaborationAgentPicker";
import {
  useAvailableCollaborationAgents,
  useChannelNotice,
  useCollaborationDirectory,
} from "./shared";

const NO_PROJECT_VALUE = "__none__";

export function CollaborationCreateDialog(props: {
  readonly env: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly onClose: () => void;
  readonly onCreated?: ((roomId: string) => void) | undefined;
}) {
  const { env, projectId, onClose, onCreated } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const projects = useProjects().filter(
    (project) => project.environmentId === env && !project.isScratch,
  );
  const available = useAvailableCollaborationAgents(env);
  const directory = useCollaborationDirectory(env);
  const channelNotice = useChannelNotice(directory.data?.channel);
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);

  const [projectValue, setProjectValue] = useState<string>(projectId ?? NO_PROJECT_VALUE);
  const [selection, setSelection] = useState<CollaborationAgentRef[] | null>(null);
  const [requestId, setRequestId] = useState(randomUUID);

  const resolvedProjectId =
    projectId ?? (projectValue === NO_PROJECT_VALUE ? null : (projectValue as ProjectId));
  const selectedProject =
    resolvedProjectId !== null
      ? (projects.find((entry) => entry.id === resolvedProjectId) ?? null)
      : null;
  const { selectedAgents, selectedEntries, singleProjectBotMode, singleProjectBot, canSubmit } =
    projectBotSelection(available, selection, resolvedProjectId);
  const unavailable = !canSubmit || (singleProjectBotMode && !selectedProject);
  const directEnv = singleProjectBot?.environmentId ?? env;
  const createDirect = useClawMutation(directEnv, serverEnvironment.openClawOperate, {
    kind: "create",
  });
  const activeMutation = singleProjectBotMode ? createDirect : command;
  const projectHostLabel =
    environments.find((entry) => entry.environmentId === env)?.label?.trim() || undefined;

  const [customSettings, setCustomSettings] = useState<CollaborationSettings | null>(null);
  const settings = newCollaborationSettings(selectedAgents, customSettings);
  const effectiveTitle = defaultCollaborationRoomTitle(
    selectedEntries.map((entry) => entry.name),
    gt("Bot room"),
  );

  const projectOptions = [
    { value: NO_PROJECT_VALUE, label: gt("No project (standalone)") },
    ...projects.map((project) => ({ value: project.id, label: project.title })),
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !activeMutation.busy) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            {singleProjectBotMode ? gt("New bot session") : gt("New bot room")}
          </DialogTitle>
        </DialogHeader>
        {available.length === 0 ? (
          <>
            <DialogPanel>
              <CollaborationAgentPicker
                env={env}
                selected={selectedAgents}
                disabled={activeMutation.busy}
                onChange={() => undefined}
              />
              <ClawNotice message={activeMutation.error} />
            </DialogPanel>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                {gt("Close")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid gap-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (unavailable) return;
              if (singleProjectBot && selectedProject) {
                void createDirect.submit(
                  nativeProjectSessionInput(
                    singleProjectBot,
                    requestId,
                    selectedProject,
                    projectHostLabel,
                  ),
                  (receipt) => {
                    onClose();
                    void navigate({
                      to: "/bots",
                      search: agentSearch(
                        {
                          env: singleProjectBot.environmentId,
                          agent: {
                            bindingId: singleProjectBot.bindingId,
                            agentId: singleProjectBot.agentId,
                          },
                        },
                        receipt.sessionKey,
                      ),
                    });
                  },
                );
                return;
              }
              if (!effectiveTitle) return;
              void command.submit(
                {
                  kind: "create",
                  requestId,
                  title: effectiveTitle,
                  autoTitle: true,
                  projectId: resolvedProjectId,
                  agents: selectedAgents,
                  ...(directory.data?.roomControls && { settings }),
                },
                (receipt) => {
                  onCreated?.(receipt.roomId);
                  onClose();
                  void navigate({ to: "/bots", search: { env, room: receipt.roomId } });
                },
              );
            }}
          >
            <DialogPanel>
              <CollaborationAgentPicker
                env={env}
                selected={selectedAgents}
                disabled={activeMutation.busy}
                onChange={(next) => {
                  setSelection(next);
                  setRequestId(randomUUID());
                }}
              />

              {projectId === undefined && projects.length > 0 && (
                <label className="grid gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">
                    {gt("Project scope")}
                  </span>
                  <BotSelect
                    label={gt("Project scope")}
                    value={projectValue}
                    options={projectOptions}
                    onChange={(value) => {
                      setProjectValue(value);
                      setRequestId(randomUUID());
                    }}
                  />
                </label>
              )}

              {directory.data?.roomControls && selectedEntries.length > 1 && (
                <div className="grid gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">
                    {gt("Who replies")}
                  </span>
                  <RoomReplyPicker
                    members={selectedEntries}
                    value={settings.replies}
                    onChange={(replies) => {
                      setCustomSettings({ ...settings, replies });
                      setRequestId(randomUUID());
                    }}
                  />
                </div>
              )}
              <ClawNotice
                message={
                  activeMutation.error ||
                  (!singleProjectBotMode &&
                  selectedAgents.some((agent) => agent.environmentId === env)
                    ? channelNotice
                    : null)
                }
              />
            </DialogPanel>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={activeMutation.busy}
                onClick={onClose}
              >
                {gt("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  !activeMutation.allowed ||
                  !activeMutation.online ||
                  activeMutation.busy ||
                  unavailable
                }
              >
                {singleProjectBotMode ? <BotIcon /> : <MessagesSquareIcon />}
                {singleProjectBotMode ? gt("Start bot session") : gt("Create room")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogPopup>
    </Dialog>
  );
}

export function CollaborationDirectorySection(props: {
  readonly env: EnvironmentId;
  readonly query: string;
  readonly archived: boolean;
}) {
  const { env, query, archived } = props;
  const gt = useGT();
  const directory = useCollaborationDirectory(env);
  const agentAvatars = new Map(useAvailableCollaborationAgents(env).map((a) => [a.key, a]));
  if (!directory.supported) return null;
  const rooms = filterCollaborationRooms(directory.data?.rooms ?? [], {
    query,
    archived,
    projectId: "none",
  }).filter((room) => room.workerThreadId === null);
  if (rooms.length === 0 && !directory.error) return null;

  return (
    <section aria-label={gt("Bot rooms")} className="grid gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {archived ? gt("Archived bot rooms") : gt("Bot rooms")}
        </h2>
        <span className="text-xs text-muted-foreground">{rooms.length}</span>
      </div>
      <ClawNotice message={directory.error} />
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {rooms.map((room) => {
          const runningCount = room.members.filter((member) => member.state === "running").length;
          return (
            <Link
              key={room.id}
              to="/bots"
              search={{ env, room: room.id }}
              className="flex min-w-0 items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-accent/50"
            >
              <BotSessionAvatars
                avatars={collaborationRoomAvatars(room, agentAvatars)}
                size="regular"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{room.title}</span>
                  {runningCount > 0 && (
                    <Badge variant="info" size="sm">
                      {gt("Running")}
                    </Badge>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {room.lastMessage ||
                    room.members.map((member) => member.name).join(", ") ||
                    gt("No messages yet")}
                </p>
              </div>
              <Badge variant="secondary" size="sm">
                <UsersIcon />
                {room.members.length}
              </Badge>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function CollaborationSidebarRows(props: {
  readonly env: EnvironmentId;
  readonly hostLabel?: string | undefined;
}) {
  const { env, hostLabel } = props;
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const directory = useCollaborationDirectory(env);
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);
  const agentAvatars = new Map(useAvailableCollaborationAgents(env).map((a) => [a.key, a]));
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  if (!directory.supported || !directory.data) return null;
  const rooms = filterCollaborationRooms(directory.data.rooms, {
    archived: false,
    projectId: "none",
  })
    .filter((room) => room.workerThreadId === null)
    .slice(0, 6);
  if (rooms.length === 0) return null;

  return (
    <div className="flex flex-col gap-px">
      {rooms.map((room: CollaborationRoom) => {
        const active = selected?.room === room.id && (!selected.env || selected.env === env);
        const running = collaborationRoomRunning(room);
        const frame = running ? "working" : undefined;
        const flow = sidebarStatusHasFlow(frame);
        return (
          <Link
            key={room.id}
            ref={flow ? observeVisibleAnimation : undefined}
            to="/bots"
            search={{ env, room: room.id }}
            onClick={isMobile ? () => setOpenMobile(false) : undefined}
            onContextMenu={(event) => {
              const api = readLocalApi();
              if (!api || !command.allowed) return;
              event.preventDefault();
              event.stopPropagation();
              void settlePromise(() =>
                api.contextMenu.show<"regenerateTitle">(
                  [
                    {
                      id: "regenerateTitle",
                      label: gt("Regenerate title"),
                      icon: "refresh-cw",
                      disabled: command.busy,
                    },
                  ],
                  { x: event.clientX, y: event.clientY },
                  contextMenuSourceOf(event),
                ),
              ).then((result) => {
                if (result._tag === "Success" && result.value === "regenerateTitle") {
                  void command.submit({ kind: "regenerateTitle", roomId: room.id });
                }
              });
            }}
            data-session-status={frame}
            data-session-flow={flow ? "" : undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              sidebarSessionSurfaceClassName({ active }),
              "flex h-9 min-w-0 items-center gap-2.5 rounded-md ps-6 pe-2.5",
            )}
          >
            <BotSessionAvatars avatars={collaborationRoomAvatars(room, agentAvatars)} />
            <span
              dir={textDirection(room.title)}
              className="min-w-0 truncate text-start text-sm font-medium text-sidebar-foreground"
            >
              {room.title}
            </span>
            {hostLabel && <BotHostIcon env={env} label={hostLabel} />}
            <span className="ml-auto inline-flex shrink-0 items-center justify-end text-xs text-secondary-label tabular-nums">
              {running ? (
                <span className="inline-flex items-center gap-1 font-medium text-info-foreground">
                  <CircleDashedIcon aria-hidden className="size-3 shrink-0" />
                  {gt("Working", { $context: "thread status" })}
                </span>
              ) : (
                <SidebarRelativeTimeLabel
                  timestamp={room.updatedAt > 0 ? new Date(room.updatedAt).toJSON() : null}
                />
              )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
