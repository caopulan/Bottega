import { openClawRoleTemplates } from "@renaissancemind/client-runtime/openClawRoleTemplates";
import { BotSelect } from "../BotSelect";
import { useAtomValue } from "@effect/atom-react";
import { suggestedOpenClawId } from "@renaissancemind/client-runtime/openClawChat";
import {
  isOpenClawNewAgentId,
  openClawAllows,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useId, useState } from "react";
import { randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import { Checkbox } from "../../ui/checkbox";
import { OpenClawFiles } from "./OpenClawManagement";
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
  const translate = useMessages();
  const navigate = useNavigate();
  const create = useClawMutation(env, serverEnvironment.openClawConfigure);
  const initialize = useClawMutation(env, serverEnvironment.openClawManage, {
    kind: "initializeRole",
  });
  const mayReadCatalog = useAtomValue(serverEnvironment.openClawSetSession.permissionAtom(env));
  const enhanced =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [model, setModel] = useState("");
  const [emoji, setEmoji] = useState("");
  const [editedId, setEditedId] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [skillsStep, setSkillsStep] = useState<"inherit" | "choose" | "edit">("inherit");
  const canChooseSkills =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env, { kind: "enableSkill" })) &&
    openClawAllows(directory.scopes, "admin");
  const [fallback] = useState(() => "bot-" + randomUUID().slice(0, 8));
  const modelsId = useId();
  const bindingId = directory.bindingId;
  const source = directory.agents[0]?.id;
  const models = useEnvironmentQuery(
    mayReadCatalog && enhanced && bindingId && source
      ? serverEnvironment.openClawControls({
          environmentId: env,
          input: { bindingId, agentId: source, includeModels: true },
        })
      : null,
  );
  const agentId = created ?? editedId ?? suggestedOpenClawId(name, fallback, directory.agents);
  const issue =
    agentId && !isOpenClawNewAgentId(agentId)
      ? gt("Use a lowercase ID such as research or code-review.")
      : !created && directory.agents.some((agent) => agent.id === agentId)
        ? gt("An agent with this ID already exists.")
        : "";
  const busy = create.busy || initialize.busy;
  const available = bindingId && directory.canCreateAgent && create.allowed;
  const open = (id: string) => {
    if (bindingId)
      void navigate({
        to: "/bots",
        search: agentSearch({ env, agent: { bindingId, agentId: id } }),
      });
  };
  const finish = (id: string) => {
    if (!bindingId) return;
    const next = () => {
      if (skillsStep === "choose" && canChooseSkills) setSkillsStep("edit");
      else open(id);
    };
    if (!role.trim()) return next();
    void initialize.submit(
      { kind: "initializeRole", bindingId, agentId: id, role: role.trim() },
      next,
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !busy) close();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("New bot")}</DialogTitle>
        </DialogHeader>
        {created && bindingId && skillsStep === "edit" ? (
          <>
            <DialogPanel>
              <OpenClawFiles
                view="skills"
                env={env}
                agent={{ bindingId, agentId: created }}
                scopes={directory.scopes}
              />
            </DialogPanel>
            <DialogFooter>
              <Button onClick={() => open(created)}>{gt("Open bot")}</Button>
            </DialogFooter>
          </>
        ) : available ? (
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim() || !agentId || issue || busy) return;
              if (created) return finish(created);
              void create.submit(
                {
                  kind: "createAgent",
                  bindingId,
                  agentId,
                  name: name.trim(),
                  ...(enhanced && emoji.trim() ? { emoji: emoji.trim() } : {}),
                  ...(enhanced && model.trim() ? { model: model.trim() } : {}),
                },
                () => {
                  setCreated(agentId);
                  finish(agentId);
                },
              );
            }}
          >
            <DialogPanel>
              <fieldset disabled={busy || !!created} className="grid gap-3">
                <div className="flex items-end gap-2">
                  {enhanced && (
                    <label className="grid w-20 gap-1 text-sm">
                      {gt("Emoji")}
                      <Input
                        value={emoji}
                        onChange={(e) => setEmoji(e.target.value)}
                        maxLength={16}
                      />
                    </label>
                  )}
                  <label className="grid flex-1 gap-1 text-sm">
                    {gt("Name")}
                    <Input
                      autoFocus
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={180}
                    />
                  </label>
                </div>
                {enhanced && (
                  <label className="grid gap-1 text-sm">
                    {gt("Default model")}
                    <Input
                      list={modelsId}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      maxLength={256}
                      placeholder={gt("Use Gateway default")}
                    />
                    <datalist id={modelsId}>
                      {models.data?.models.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </datalist>
                  </label>
                )}
                {enhanced && (initialize.allowed || canChooseSkills) && (
                  <details>
                    <summary className="cursor-pointer text-sm text-muted-foreground">
                      {gt("Advanced")}
                    </summary>
                    <div className="mt-2 grid gap-3">
                      {initialize.allowed && (
                        <BotSelect
                          label={gt("Role template")}
                          value={
                            openClawRoleTemplates.find((t) => translate(t.does) === role)?.id ?? ""
                          }
                          options={[
                            { value: "", label: gt("Custom") },
                            ...openClawRoleTemplates.map((t) => ({
                              value: t.id,
                              label: translate(t.name),
                            })),
                          ]}
                          onChange={(value) => {
                            const template = openClawRoleTemplates.find((t) => t.id === value);
                            if (template) {
                              setRole(translate(template.does));
                              if (!name.trim()) setName(translate(template.name));
                            } else setRole("");
                          }}
                        />
                      )}
                      {canChooseSkills && (
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={skillsStep === "choose"}
                            onCheckedChange={(checked) =>
                              setSkillsStep(checked ? "choose" : "inherit")
                            }
                          />
                          {gt("Custom skill selection")}
                        </label>
                      )}
                    </div>
                  </details>
                )}
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground">
                    {gt("Agent ID")}
                    {agentId ? " · " + agentId : ""}
                  </summary>
                  <Input
                    className="mt-2"
                    aria-label={gt("Agent ID")}
                    value={agentId}
                    onChange={(e) => setEditedId(e.target.value || null)}
                    maxLength={64}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </details>
              </fieldset>
              {enhanced && initialize.allowed && (
                <label className="grid gap-1 text-sm">
                  {gt("Role")}
                  <Textarea
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    maxLength={4096}
                    disabled={busy}
                  />
                </label>
              )}
              <ClawNotice
                message={
                  issue || create.error || initialize.error || (created ? gt("Bot created") : null)
                }
              />
            </DialogPanel>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={created ? () => open(created) : close}
              >
                {created ? gt("Open bot") : gt("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={busy || !create.online || !name.trim() || !agentId || !!issue}
              >
                {created ? gt("Save role") : gt("Create bot")}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <DialogPanel>
            <ClawNotice
              message={
                directory.detail ||
                gt("Connect a Gateway with administrator access to create a bot.")
              }
            />
          </DialogPanel>
        )}
      </DialogPopup>
    </Dialog>
  );
}
