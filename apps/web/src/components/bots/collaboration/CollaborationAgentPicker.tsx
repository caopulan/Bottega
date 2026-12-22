import { RoomMemberModel } from "./RoomActivity";
import {
  collaborationAgentKey,
  MAX_COLLABORATION_MEMBERS,
} from "@renaissancemind/client-runtime/collaboration";
import type { CollaborationAgentRef, EnvironmentId } from "@renaissancemind/contracts";
import { useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { Badge } from "../../ui/badge";
import { Input } from "../../ui/input";
import { BotHostIcon } from "../BotHostIcon";
import { ClawAvatar, OpenClawSetupButton } from "../openclaw/OpenClawDirectory";
import { useAvailableCollaborationAgents, type AvailableCollaborationAgent } from "./shared";

export function CollaborationAgentPicker(props: {
  readonly env: EnvironmentId;
  readonly selected: readonly CollaborationAgentRef[];
  readonly onChange: (
    next: CollaborationAgentRef[],
    selectedEntries: AvailableCollaborationAgent[],
  ) => void;
  readonly existingAgentKeys?: ReadonlySet<string> | undefined;
  readonly maxSelectable?: number | undefined;
  readonly disabled?: boolean | undefined;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const available = useAvailableCollaborationAgents(props.env);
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
      <div className="grid gap-2.5 rounded-lg border border-dashed border-border p-3 text-sm">
        <p className="text-muted-foreground">
          {gt(
            "No OpenClaw assistants are available yet. Connect an OpenClaw Gateway or create an assistant first.",
          )}
        </p>
        <div>
          <OpenClawSetupButton env={props.env} />
        </div>
      </div>
    );
  }

  const toggle = (entry: AvailableCollaborationAgent) => {
    if (props.disabled || props.existingAgentKeys?.has(entry.key)) return;
    const isSelected = selectedKeys.has(entry.key);
    const next: CollaborationAgentRef[] = isSelected
      ? props.selected.filter((candidate) => collaborationAgentKey(candidate) !== entry.key)
      : props.selected.length < maxSelectable
        ? [...props.selected, entry.agent]
        : [...props.selected];
    const nextSet = new Set(next.map(collaborationAgentKey));
    props.onChange(
      next,
      available.filter((candidate) => nextSet.has(candidate.key)),
    );
  };

  return (
    <div className="grid gap-2">
      {available.length > 4 && (
        <Input
          aria-label={gt("Search bots")}
          placeholder={gt("Search bots…")}
          value={query}
          disabled={props.disabled}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {props.selected.length > 0 && (
        <div className="flex items-center justify-end text-xs text-muted-foreground tabular-nums">
          <span>
            {gt("{count} selected", { count: props.selected.length })}
            {maxSelectable < MAX_COLLABORATION_MEMBERS ? ` / ${maxSelectable}` : ""}
          </span>
        </div>
      )}
      <div
        role="group"
        aria-label={gt("Available OpenClaw bots")}
        className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-background"
      >
        {filtered.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">{gt("No matching assistants.")}</p>
        ) : (
          filtered.map((entry) => {
            const alreadyJoined = props.existingAgentKeys?.has(entry.key) === true;
            const checked = selectedKeys.has(entry.key);
            const atLimit = !checked && props.selected.length >= maxSelectable;
            return (
              <button
                key={entry.key}
                type="button"
                aria-pressed={checked}
                disabled={props.disabled || alreadyJoined || atLimit}
                onClick={() => toggle(entry)}
                className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-accent/60 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <span
                  aria-hidden
                  className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                    checked
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background"
                  }`}
                >
                  {checked ? <CheckIcon className="size-3" /> : null}
                </span>
                <ClawAvatar
                  small
                  avatar={entry.avatar}
                  name={entry.name}
                  identity={entry.agent.agentId}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium">{entry.label}</span>
                    {entry.hostLabel && (
                      <BotHostIcon env={entry.agent.environmentId} label={entry.hostLabel} />
                    )}
                  </span>
                  {checked && <RoomMemberModel agent={entry.agent} sessionKey={entry.sessionKey} />}
                </span>
                {alreadyJoined ? (
                  <Badge variant="secondary" size="sm">
                    {gt("In room")}
                  </Badge>
                ) : !entry.ready ? (
                  <Badge variant="outline" size="sm">
                    {gt("Offline")}
                  </Badge>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
