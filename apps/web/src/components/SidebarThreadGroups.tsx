import { scopeThreadRef, scopedThreadKey } from "@renaissancemind/client-runtime/environment";
import type { EnvironmentThreadShell } from "@renaissancemind/client-runtime/state/models";
import type { EnvironmentId, ScopedThreadRef } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  PinIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { randomUUID } from "~/lib/utils";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";

const Groups = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    pinned: Schema.Boolean,
    collapsed: Schema.Boolean,
    keys: Schema.Array(Schema.String),
  }),
);
type Group = (typeof Groups.Type)[number];
type Thread = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "title"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
>;
export const useThreadGroupsEnabled = () =>
  useLocalStorage("bottega:labs:threadGroups", false, Schema.Boolean);

function GroupNameForm(props: {
  initial: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(props.initial);
  return (
    <form
      className="flex items-center gap-1 py-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) props.onSave(name.trim());
      }}
    >
      <Input
        size="compact"
        aria-label={gt("Group name")}
        autoFocus
        maxLength={80}
        value={name}
        onValueChange={setName}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            props.onCancel();
          }
        }}
      />
      <Button
        type="submit"
        variant="ghost"
        size="icon-xs"
        disabled={!name.trim()}
        aria-label={gt("Save group")}
      >
        <CheckIcon />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={props.onCancel}
        aria-label={gt("Cancel")}
      >
        <XIcon />
      </Button>
    </form>
  );
}

export function SidebarThreadGroups(props: {
  threads: ReadonlyArray<Thread>;
  currentKey: string | null;
  labels: ReadonlyMap<EnvironmentId, string>;
  onOpen: (thread: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [groups, setGroups] = useLocalStorage("bottega:sidebar:threadGroups", [], Groups);
  const [editing, setEditing] = useState<string | null>(null);
  // Use only the rows allowed by the current project, environment and visibility filters.
  const visible = new Map(
    props.threads.map((t) => [scopedThreadKey(scopeThreadRef(t.environmentId, t.id)), t]),
  );
  const selected =
    props.currentKey !== null && visible.has(props.currentKey) ? props.currentKey : null;
  const addLabel = gt("Add current thread");
  const update = (id: string, edit: (g: Group) => Group) =>
    setGroups((prev) => prev.map((g) => (g.id === id ? edit(g) : g)));
  const cancel = () => setEditing(null);
  return (
    <section
      aria-label={gt("Thread groups")}
      className="mb-2 flex flex-col gap-px border-b border-sidebar-border px-1 pb-2"
    >
      <div className="flex items-center justify-between ps-1.5 text-xs font-medium text-muted-foreground">
        {gt("Thread groups")}
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt("New thread group")}
          title={gt("New thread group")}
          onClick={() => setEditing("")}
        >
          <PlusIcon />
        </Button>
      </div>
      {editing === "" ? (
        <GroupNameForm
          initial=""
          onCancel={cancel}
          onSave={(name) => {
            const group = {
              id: randomUUID(),
              name,
              pinned: false,
              collapsed: false,
              keys: selected === null ? [] : [selected],
            };
            setGroups((prev) => [...prev, group]);
            cancel();
          }}
        />
      ) : null}
      {[...groups]
        .sort((a, b) => Number(b.pinned) - Number(a.pinned))
        .map((group) => {
          if (editing === group.id)
            return (
              <GroupNameForm
                key={group.id}
                initial={group.name}
                onCancel={cancel}
                onSave={(name) => {
                  update(group.id, (g) => ({ ...g, name }));
                  cancel();
                }}
              />
            );
          const rows = group.keys.flatMap((key) => {
            const thread = visible.get(key);
            return thread
              ? [
                  {
                    key,
                    thread,
                    urgent:
                      thread.hasPendingApprovals ||
                      thread.hasPendingUserInput ||
                      thread.pendingSubagentRequest != null,
                  },
                ]
              : [];
          });
          const urgent = rows.filter((row) => row.urgent).length;
          return (
            <div key={group.id}>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium hover:bg-sidebar-row-hover"
                  aria-expanded={!group.collapsed}
                  onClick={() => update(group.id, (g) => ({ ...g, collapsed: !g.collapsed }))}
                >
                  {group.collapsed ? (
                    <ChevronRightIcon className="size-3.5 shrink-0" />
                  ) : (
                    <ChevronDownIcon className="size-3.5 shrink-0" />
                  )}
                  {group.pinned ? (
                    <PinIcon className="size-3 shrink-0" aria-label={gt("Pinned")} />
                  ) : null}
                  <span className="truncate">{group.name}</span>
                  {urgent > 0 ? (
                    <span
                      className="ms-auto rounded-full bg-warning-surface px-1.5 text-warning-foreground"
                      aria-label={gt("Needs your input")}
                    >
                      {urgent}
                    </span>
                  ) : null}
                </button>
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        variant="ghost-muted"
                        size="icon-xs"
                        aria-label={gt("Group options")}
                      />
                    }
                  >
                    <EllipsisIcon />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem
                      disabled={selected === null || group.keys.includes(selected)}
                      onClick={() => {
                        if (selected !== null)
                          update(group.id, (g) => ({
                            ...g,
                            collapsed: false,
                            keys: [...new Set([...g.keys, selected])],
                          }));
                      }}
                    >
                      {addLabel}
                    </MenuItem>
                    <MenuItem
                      onClick={() => update(group.id, (g) => ({ ...g, pinned: !g.pinned }))}
                    >
                      {group.pinned ? gt("Unpin group") : gt("Pin group")}
                    </MenuItem>
                    <MenuItem onClick={() => setEditing(group.id)}>{gt("Rename group")}</MenuItem>
                    <MenuItem
                      variant="destructive"
                      onClick={() => setGroups((prev) => prev.filter((g) => g.id !== group.id))}
                    >
                      {gt("Remove group and keep threads")}
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              </div>
              {group.collapsed ? null : rows.length === 0 ? (
                <p className="ps-6 py-1 text-xs text-muted-foreground">
                  {gt("No visible threads")}
                </p>
              ) : (
                rows.map(({ key, thread, urgent }) => {
                  const label = props.labels.get(thread.environmentId);
                  return (
                    <div
                      key={key}
                      className="group/group-row flex items-center gap-1 rounded-md ps-5 hover:bg-sidebar-row-hover"
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start text-xs aria-current:font-semibold"
                        aria-current={selected === key ? "page" : undefined}
                        onClick={() =>
                          props.onOpen(scopeThreadRef(thread.environmentId, thread.id))
                        }
                      >
                        {urgent ? (
                          <span
                            aria-label={gt("Needs your input")}
                            className="size-1.5 shrink-0 rounded-full bg-warning"
                          />
                        ) : null}
                        <span className="truncate">{thread.title}</span>
                        {label ? (
                          <span className="ms-auto max-w-1/3 truncate text-muted-foreground">
                            {label}
                          </span>
                        ) : null}
                      </button>
                      <span className="opacity-0 group-hover/group-row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                        <Button
                          size="icon-xs"
                          variant="ghost-muted"
                          aria-label={gt("Remove from group")}
                          onClick={() =>
                            update(group.id, (g) => ({
                              ...g,
                              keys: g.keys.filter((k) => k !== key),
                            }))
                          }
                        >
                          <XIcon />
                        </Button>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
    </section>
  );
}
