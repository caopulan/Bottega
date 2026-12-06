import {
  defaultCollaborationRoomTitle,
  filterCollaborationRooms,
  findWorkerCollaborationRoom,
  partitionCollaborationProposals,
} from "@t3tools/client-runtime/collaboration";
import type {
  CollaborationAgentRef,
  CollaborationRoom,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { Link, useMatch, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  FolderIcon,
  MessagesSquareIcon,
  PlusIcon,
  ShieldAlertIcon,
  TerminalIcon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";

import { randomUUID } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { useProjects } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Input } from "../../ui/input";
import { useSidebarMobile } from "../../ui/sidebar";
import { BotSelect } from "../BotSelect";
import { ClawNotice, useClawMutation } from "../openclaw/shared";
import { CollaborationAgentPicker } from "./CollaborationAgentPicker";
import { CollaborationPendingProposals } from "./CollaborationProposals";
import {
  useChannelNotice,
  useCollaborationDirectory,
  type AvailableCollaborationAgent,
} from "./shared";

const NO_PROJECT_VALUE = "__none__";

export function CollaborationCreateDialog(props: {
  readonly env: EnvironmentId;
  readonly initialProjectId?: ProjectId | null | undefined;
  readonly onClose: () => void;
  readonly onCreated?: ((roomId: string) => void) | undefined;
}) {
  const { env, initialProjectId, onClose, onCreated } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const projects = useProjects().filter(
    (project) => project.environmentId === env && !project.isScratch,
  );
  const directory = useCollaborationDirectory(env);
  const channelNotice = useChannelNotice(directory.data?.channel);
  const command = useClawMutation(env, serverEnvironment.collaborationCommand);

  const [title, setTitle] = useState("");
  const [projectValue, setProjectValue] = useState<string>(initialProjectId ?? NO_PROJECT_VALUE);
  const [selectedAgents, setSelectedAgents] = useState<CollaborationAgentRef[]>([]);
  const [selectedEntries, setSelectedEntries] = useState<AvailableCollaborationAgent[]>([]);
  const [requestId, setRequestId] = useState(randomUUID);

  const suggestedTitle = defaultCollaborationRoomTitle(
    selectedEntries.map((entry) => entry.name),
    gt("Bot chat"),
  );
  const effectiveTitle = title.trim() || suggestedTitle;

  const projectOptions = [
    { value: NO_PROJECT_VALUE, label: gt("No project (standalone)") },
    ...projects.map((project) => ({ value: project.id, label: project.title })),
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !command.busy) onClose();
      }}
    >
      <DialogPopup>
        <DialogTitle>{gt("New bot chat")}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {gt(
            "Start a chat with one or multiple OpenClaw bots inside or outside a project. Single and multi-bot chats share the same room experience.",
          )}
        </p>

        <form
          className="grid gap-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (selectedAgents.length === 0 || !effectiveTitle) return;
            void command.submit(
              {
                kind: "create",
                requestId,
                title: effectiveTitle,
                projectId: projectValue === NO_PROJECT_VALUE ? null : (projectValue as ProjectId),
                agents: selectedAgents,
              },
              (receipt) => {
                onCreated?.(receipt.roomId);
                onClose();
                void navigate({ to: "/bots", search: { env, room: receipt.roomId } });
              },
            );
          }}
        >
          <label className="grid gap-1.5 text-sm">
            {gt("Room title (optional)")}
            <Input
              value={title}
              maxLength={200}
              placeholder={suggestedTitle}
              disabled={command.busy}
              onChange={(event) => {
                setTitle(event.target.value);
                setRequestId(randomUUID());
              }}
            />
          </label>

          <label className="grid gap-1.5 text-sm">
            {gt("Project scope")}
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

          <ClawNotice message={channelNotice || command.error} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={command.busy} onClick={onClose}>
              {gt("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={
                !command.allowed || !command.online || command.busy || selectedAgents.length === 0
              }
            >
              <MessagesSquareIcon />
              {gt("Create chat")}
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function CollaborationNewRoomButton(props: { readonly env: EnvironmentId }) {
  const gt = useGT();
  const directory = useCollaborationDirectory(props.env);
  const command = useClawMutation(props.env, serverEnvironment.collaborationCommand);
  const [open, setOpen] = useState(false);
  if (!directory.supported || !command.allowed) return null;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PlusIcon />
        {gt("New bot chat")}
      </Button>
      {open && <CollaborationCreateDialog env={props.env} onClose={() => setOpen(false)} />}
    </>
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
  const projects = useProjects();
  if (!directory.supported) return null;
  const rooms = filterCollaborationRooms(directory.data?.rooms ?? [], { query, archived });
  if (rooms.length === 0 && !directory.error) return null;

  return (
    <section aria-label={gt("Bot chats")} className="grid gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {archived ? gt("Archived bot chats") : gt("Bot chats")}
        </h2>
        <span className="text-xs text-muted-foreground">{rooms.length}</span>
      </div>
      <ClawNotice message={directory.error} />
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {rooms.map((room) => {
          const project = room.projectId
            ? projects.find(
                (candidate) => candidate.environmentId === env && candidate.id === room.projectId,
              )
            : null;
          const runningCount = room.members.filter((member) => member.state === "running").length;
          return (
            <Link
              key={room.id}
              to="/bots"
              search={{ env, room: room.id }}
              className="flex min-w-0 items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-accent/50"
            >
              <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{room.title}</span>
                  {room.workerThreadId && (
                    <Badge variant="info" size="sm">
                      <TerminalIcon />
                      {gt("Worker room")}
                    </Badge>
                  )}
                  {project && (
                    <Badge variant="outline" size="sm">
                      <FolderIcon />
                      {project.title}
                    </Badge>
                  )}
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
  readonly showHost: boolean;
  readonly hostLabel?: string | undefined;
}) {
  const { env, showHost, hostLabel } = props;
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const directory = useCollaborationDirectory(env);
  const selected = useMatch({ from: "/_chat/bots", shouldThrow: false })?.search;
  if (!directory.supported || !directory.data) return null;
  const rooms = filterCollaborationRooms(directory.data.rooms, { archived: false }).slice(0, 6);
  if (rooms.length === 0) return null;

  return (
    <div className="space-y-0.5 pt-0.5">
      {rooms.map((room: CollaborationRoom) => {
        const active = selected?.room === room.id && (!selected.env || selected.env === env);
        const running = room.members.some((member) => member.state === "running");
        return (
          <Link
            key={room.id}
            to="/bots"
            search={{ env, room: room.id }}
            onClick={isMobile ? () => setOpenMobile(false) : undefined}
            aria-current={active ? "page" : undefined}
            className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent aria-[current=page]:bg-accent"
          >
            <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-medium">{room.title}</span>
            {showHost && hostLabel && (
              <span className="shrink-0 truncate text-xs text-muted-foreground">{hostLabel}</span>
            )}
            <span className="shrink-0 text-xs text-muted-foreground">
              {running ? gt("Running") : room.members.length}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function CollaborationWorkerBar(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const { environmentId, threadId } = props;
  const gt = useGT();
  const directory = useCollaborationDirectory(environmentId);
  const room = directory.data ? findWorkerCollaborationRoom(directory.data.rooms, threadId) : null;
  const liveRoom = useEnvironmentQuery(
    room && !room.archived
      ? serverEnvironment.collaborationRoom({
          environmentId,
          input: { roomId: room.id, limit: 20 },
        })
      : null,
  );
  const [expandedProposals, setExpandedProposals] = useState(false);

  if (!room || room.archived) return null;

  const proposals = partitionCollaborationProposals(liveRoom.data?.proposals ?? [], threadId);
  const pendingCount = proposals.pending.length;
  const runningCount = room.members.filter((member) => member.state === "running").length;
  const openSidePanel = () =>
    useRightPanelStore.getState().open({ environmentId, threadId }, "collaboration");

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-1.5 px-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-card/80 px-2.5 py-1.5 text-xs">
        <button
          type="button"
          onClick={openSidePanel}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:text-foreground"
        >
          <UsersIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-medium text-foreground">{room.title}</span>
          <span className="shrink-0 text-muted-foreground">
            {gt("{count, plural, one {{count} bot} other {{count} bots}}", {
              count: room.members.length,
            })}
          </span>
          {runningCount > 0 && (
            <Badge variant="info" size="sm">
              {gt("Running")}
            </Badge>
          )}
          {room.lastMessage && (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {room.lastMessage}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {pendingCount > 0 && (
            <Button
              type="button"
              size="xs"
              variant={expandedProposals ? "secondary" : "outline"}
              onClick={() => setExpandedProposals(!expandedProposals)}
            >
              <ShieldAlertIcon />
              {gt("{count, plural, one {{count} proposal} other {{count} proposals}}", {
                count: pendingCount,
              })}
            </Button>
          )}
          <Button type="button" size="xs" variant="ghost" onClick={openSidePanel}>
            {gt("Open room")}
          </Button>
        </div>
      </div>

      {pendingCount > 0 && expandedProposals && (
        <CollaborationPendingProposals
          env={environmentId}
          proposals={proposals.pending}
          hideWorkerLink
        />
      )}
    </div>
  );
}
