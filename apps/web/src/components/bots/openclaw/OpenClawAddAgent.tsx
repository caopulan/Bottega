import { useNavigate } from "@tanstack/react-router";
import {
  isOpenClawNewAgentId,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { agentSearch, ClawNotice, useClawMutation } from "./shared";

export function OpenClawAddAgent({
  env,
  directory,
  close,
}: {
  env: EnvironmentId;
  directory: typeof OpenClawDirectory.Type;
  close: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const action = useClawMutation(env, serverEnvironment.openClawConfigure);
  const [open, setOpen] = useState(false);
  const [agentId, setId] = useState("");
  const [name, setName] = useState("");
  const bindingId = directory.bindingId;
  if (!bindingId || !directory.canCreateAgent || !action.allowed) return null;
  if (!open)
    return (
      <div>
        <Button size="sm" variant="outline" disabled={!action.online} onClick={() => setOpen(true)}>
          <PlusIcon />
          {gt("Add agent")}
        </Button>
      </div>
    );
  const issue =
    agentId && !isOpenClawNewAgentId(agentId)
      ? gt("Use a lowercase ID such as research or code-review.")
      : directory.agents.some((agent) => agent.id === agentId)
        ? gt("An agent with this ID already exists.")
        : "";
  return (
    <form
      className="grid gap-3 rounded-lg border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!agentId || issue) return;
        void action.submit(
          {
            kind: "createAgent",
            bindingId,
            agentId,
            ...(name.trim() ? { name: name.trim() } : {}),
          },
          () => {
            close();
            void navigate({
              to: "/bots",
              search: agentSearch({ env, agent: { bindingId, agentId } }),
            });
          },
        );
      }}
    >
      <label className="grid gap-1.5 text-sm">
        {gt("Agent ID")}
        <Input
          required
          value={agentId}
          onChange={(e) => setId(e.target.value)}
          maxLength={64}
          placeholder="research"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        {gt("Display name (optional)")}
        <Input
          value={name}
          maxLength={180}
          onChange={(e) => setName(e.target.value)}
          placeholder={agentId}
        />
      </label>
      <ClawNotice message={issue || action.error} />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={action.busy}
          onClick={() => setOpen(false)}
        >
          {gt("Cancel")}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={!action.online || action.busy || !agentId || !!issue}
        >
          {gt("Add agent")}
        </Button>
      </div>
    </form>
  );
}
