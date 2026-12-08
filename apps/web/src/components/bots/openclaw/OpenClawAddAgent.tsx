import { useAtomValue } from "@effect/atom-react";
import { suggestedOpenClawId } from "@renaissancemind/client-runtime/openClawChat";
import { openClawRoleTemplates } from "@renaissancemind/client-runtime/openClawRoleTemplates";
import {
  isOpenClawNewAgentId,
  openClawAllows,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn, randomUUID } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../ui/collapsible";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { MenuSearchInput } from "../../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { Textarea } from "../../ui/textarea";
import { BotSelect } from "../BotSelect";
import { OpenClawFiles } from "./OpenClawManagement";
import { agentSearch, ClawNotice, useClawMutation } from "./shared";

const MODEL_ROW_CLASS =
  "flex min-h-8 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-not-allowed disabled:opacity-64 sm:min-h-7";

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
  const isCoarsePointer = useMediaQuery("(pointer: coarse)");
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
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [visibleModels, setVisibleModels] = useState(40);
  const [emoji, setEmoji] = useState("");
  const [editedId, setEditedId] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [skillsStep, setSkillsStep] = useState<"inherit" | "choose" | "edit">("inherit");
  const modelSearchRef = useRef<HTMLInputElement>(null);
  const modelPopupRef = useRef<HTMLDivElement>(null);
  const canChooseSkills =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env, { kind: "enableSkill" })) &&
    openClawAllows(directory.scopes, "admin");
  const [fallback] = useState(() => "bot-" + randomUUID().slice(0, 8));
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

  const catalogModels = models.data?.models ?? [];
  const selectedEntry = catalogModels.find((entry) => entry.id === model);
  const selectedLabel = selectedEntry?.name || model || gt("Use Gateway default");
  const trimmedModelSearch = modelSearch.trim();
  const normalizedModelSearch = trimmedModelSearch.toLowerCase();
  const filteredModels = catalogModels.filter((entry) =>
    `${entry.name} ${entry.id}`.toLowerCase().includes(normalizedModelSearch),
  );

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
              <div className="grid gap-3">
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
                    <div className="grid gap-1 text-sm">
                      <span>{gt("Default model")}</span>
                      <Popover
                        open={modelPickerOpen}
                        onOpenChange={(nextOpen) => {
                          setModelSearch("");
                          setVisibleModels(40);
                          setModelPickerOpen(nextOpen);
                        }}
                      >
                        <PopoverTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full justify-between"
                              disabled={busy || !!created}
                              aria-label={gt("Default model")}
                            />
                          }
                        >
                          <span
                            className={cn("min-w-0 truncate", !model && "text-muted-foreground")}
                          >
                            {selectedLabel}
                          </span>
                          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                        </PopoverTrigger>
                        <PopoverPopup
                          ref={modelPopupRef}
                          initialFocus={isCoarsePointer ? modelPopupRef : modelSearchRef}
                          align="start"
                          width="md"
                          padding="none"
                          touchBackdrop
                        >
                          <div className="flex max-h-80 min-w-0 flex-col overflow-hidden">
                            <MenuSearchInput
                              ref={modelSearchRef}
                              busy={models.isPending}
                              aria-label={gt("Search models")}
                              placeholder={gt("Search models")}
                              value={modelSearch}
                              maxLength={256}
                              onChange={(e) => {
                                setModelSearch(e.target.value);
                                setVisibleModels(40);
                              }}
                            />
                            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5">
                              {(!trimmedModelSearch ||
                                gt("Use Gateway default")
                                  .toLowerCase()
                                  .includes(normalizedModelSearch)) && (
                                <button
                                  type="button"
                                  className={MODEL_ROW_CLASS}
                                  aria-pressed={!model}
                                  onClick={() => {
                                    setModel("");
                                    setModelPickerOpen(false);
                                  }}
                                >
                                  <span className="min-w-0 flex-1 truncate">
                                    {gt("Use Gateway default")}
                                  </span>
                                  {!model ? (
                                    <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                                  ) : null}
                                </button>
                              )}
                              {filteredModels.slice(0, visibleModels).map((entry) => {
                                const providerSlug = entry.id.includes("/")
                                  ? entry.id.split("/")[0]
                                  : null;
                                const isSelected = entry.id === model;
                                return (
                                  <button
                                    type="button"
                                    key={entry.id}
                                    className={MODEL_ROW_CLASS}
                                    aria-pressed={isSelected}
                                    onClick={() => {
                                      setModel(entry.id);
                                      setModelPickerOpen(false);
                                    }}
                                  >
                                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                                    {providerSlug ? (
                                      <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground">
                                        {providerSlug}
                                      </span>
                                    ) : null}
                                    {isSelected ? (
                                      <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
                                    ) : null}
                                  </button>
                                );
                              })}
                              {filteredModels.length > visibleModels && (
                                <div className="pt-1">
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    className="w-full"
                                    onClick={() => setVisibleModels(visibleModels + 40)}
                                  >
                                    {gt("Show more")}
                                  </Button>
                                </div>
                              )}
                              {trimmedModelSearch &&
                                !catalogModels.some((entry) => entry.id === trimmedModelSearch) && (
                                  <button
                                    type="button"
                                    className={cn(MODEL_ROW_CLASS, "mt-1 border border-border/60")}
                                    onClick={() => {
                                      setModel(trimmedModelSearch);
                                      setModelPickerOpen(false);
                                    }}
                                  >
                                    <span className="min-w-0 flex-1 truncate font-medium">
                                      {gt("Use {model}", { model: trimmedModelSearch })}
                                    </span>
                                  </button>
                                )}
                            </div>
                          </div>
                        </PopoverPopup>
                      </Popover>
                    </div>
                  )}

                  {enhanced && (initialize.allowed || canChooseSkills) && (
                    <Collapsible>
                      <CollapsibleTrigger className="group flex items-center gap-1.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-90" />
                        {gt("Advanced")}
                      </CollapsibleTrigger>
                      <CollapsiblePanel>
                        <div className="mt-2 grid gap-3">
                          {initialize.allowed && (
                            <BotSelect
                              label={gt("Role template")}
                              value={
                                openClawRoleTemplates.find((t) => translate(t.does) === role)?.id ??
                                ""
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
                      </CollapsiblePanel>
                    </Collapsible>
                  )}

                  <Collapsible>
                    <CollapsibleTrigger className="group flex items-center gap-1.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-90" />
                      <span>
                        {gt("Agent ID")}
                        {agentId ? ` · ${agentId}` : ""}
                      </span>
                    </CollapsibleTrigger>
                    <CollapsiblePanel>
                      <div className="mt-2">
                        <Input
                          aria-label={gt("Agent ID")}
                          value={agentId}
                          onChange={(e) => setEditedId(e.target.value || null)}
                          maxLength={64}
                          autoCapitalize="none"
                          spellCheck={false}
                        />
                      </div>
                    </CollapsiblePanel>
                  </Collapsible>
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
                    issue ||
                    create.error ||
                    initialize.error ||
                    (created ? gt("Bot created") : null)
                  }
                />
              </div>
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
