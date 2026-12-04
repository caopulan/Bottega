import { useAtomValue } from "@effect/atom-react";
import { botIdentityTemplates, newBotAppearance } from "@t3tools/client-runtime/botCreation";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ModelSelection, ProjectId, RuntimeMode } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowLeftIcon, LayoutTemplateIcon, MonitorIcon } from "lucide-react";
import { useRef, useState, useId } from "react";
import { randomUUID } from "../../../lib/utils";
import { useEnvironments } from "../../../state/environments";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { Button } from "../../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../../ui/dialog";
import { Input } from "../../ui/input";
import { BotAgentField } from "../BotAgentField";
import { BotProjectsField } from "../BotProjectsField";
import { BotSelect } from "../BotSelect";
import { BotAvatarTile } from "./BotAvatarTile";
import { BotPicturePicker } from "./BotPicturePicker";
import { useWritableBotHosts } from "../botEnvironments";

export function NewBotDialog({
  initialHost,
  templates = false,
  onClose,
  onCreated,
  returnFocus,
}: {
  initialHost: EnvironmentId;
  templates?: boolean;
  onClose: () => void;
  onCreated?: () => void;
  returnFocus?: React.RefObject<HTMLElement | null> | undefined;
}) {
  const gt = useGT(),
    m = useMessages(),
    navigate = useNavigate();
  const titleId = useId();
  const hosts = useWritableBotHosts();
  const { environments } = useEnvironments();
  const [env, setEnv] = useState(initialHost);
  const [id] = useState(randomUUID),
    [appearance, setAppearance] = useState(() => newBotAppearance(id));
  const [name, setName] = useState(""),
    [purpose, setPurpose] = useState("");
  const [projects, setProjects] = useState<readonly ProjectId[]>([]);
  const [model, setModel] = useState<ModelSelection | null>(null),
    [mode, setMode] = useState<RuntimeMode>("approval-required");
  const [browsing, setBrowsing] = useState(templates),
    [query, setQuery] = useState("");
  const [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const pending = useRef(false),
    nameInput = useRef<HTMLInputElement>(null),
    searchInput = useRef<HTMLInputElement>(null);
  const save = useAtomCommand(serverEnvironment.botsSave);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const canSave = hosts.includes(env);
  const label = (id: EnvironmentId) =>
    environments.find((e) => e.environmentId === id)?.label ?? id;
  const close = () => {
    if (!pending.current) onClose();
  };
  const submit = async () => {
    if (!name.trim() || pending.current || !canSave) return;
    pending.current = true;
    setSaving(true);
    setError("");
    const result = await save({
      environmentId: env,
      input: {
        botId: id,
        expectedRevision: 0,
        name: name.trim(),
        purpose,
        projectIds: projects,
        modelSelection: model,
        runtimeMode: mode,
        lifecycle: "active",
        pinned: false,
        ...(config?.botAppearance ? { appearance } : {}),
      },
    });
    pending.current = false;
    setSaving(false);
    if (result._tag === "Failure") {
      setError(String(squashAtomCommandFailure(result)));
      return;
    }
    onCreated?.();
    void navigate({ to: "/bots", search: { env, bot: result.value.id } });
  };
  const shortcut =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
      ? "⌘↵"
      : "Ctrl ↵";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup
        aria-labelledby={titleId}
        className="isolate w-full max-w-120 overflow-hidden"
        showCloseButton
        initialFocus={browsing ? searchInput : nameInput}
        finalFocus={returnFocus}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-21 opacity-45 dark:opacity-25"
          style={{
            backgroundImage: `linear-gradient(to bottom, ${appearance.color}, transparent)`,
          }}
        />
        <div className="min-h-0 overflow-y-auto px-5 pt-5 pb-4">
          <DialogTitle id={titleId} className="mr-7 mb-4">
            {browsing ? gt("Bot templates") : gt("New bot")}
          </DialogTitle>
          {browsing ? (
            <div className="space-y-3">
              <Input
                ref={searchInput}
                aria-label={gt("Search templates")}
                placeholder={gt("Search templates")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="max-h-76 overflow-y-auto">
                {botIdentityTemplates
                  .filter((t) =>
                    (m(t.name) + " " + m(t.line))
                      .toLocaleLowerCase()
                      .includes(query.toLocaleLowerCase().trim()),
                  )
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent focus-visible:bg-accent"
                      onClick={() => {
                        setName(m(t.name));
                        setPurpose(m(t.does));
                        setAppearance({ ...appearance, mascot: t.mascot });
                        setBrowsing(false);
                        setQuery("");
                      }}
                    >
                      <BotAvatarTile
                        name={m(t.name)}
                        appearance={{ ...appearance, mascot: t.mascot }}
                        className="size-9 rounded-lg"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{m(t.name)}</span>
                        <span className="block text-xs text-muted-foreground">{m(t.line)}</span>
                      </span>
                    </button>
                  ))}
              </div>
              <Button size="sm" variant="ghost" onClick={() => setBrowsing(false)}>
                <ArrowLeftIcon />
                {gt("Back")}
              </Button>
            </div>
          ) : (
            <form
              className="flex min-w-0 flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.requestSubmit();
                }
              }}
            >
              <div className="flex items-center gap-3 pt-1">
                {config?.botAppearance ? (
                  <BotPicturePicker name={name} appearance={appearance} onChange={setAppearance} />
                ) : (
                  <BotAvatarTile name={name} className="size-16 rounded-2xl text-xl" />
                )}
                <input
                  ref={nameInput}
                  aria-label={gt("Name")}
                  required
                  maxLength={100}
                  placeholder={gt("Name")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-0 flex-1 border-0 bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/65"
                />
              </div>
              <textarea
                aria-label={gt("Identity")}
                placeholder={gt("Who it is and what it does")}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                rows={5}
                maxLength={12288}
                className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm leading-relaxed shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 dark:bg-input/30"
              />
              <div className="grid grid-cols-2 items-start gap-4">
                <div className="min-w-0">
                  <div className="mb-1 text-xs font-medium text-muted-foreground">
                    {gt("Computer")}
                  </div>
                  {hosts.length > 1 ? (
                    <BotSelect
                      label={gt("Computer")}
                      value={env}
                      options={hosts.map((id) => ({ value: id, label: label(id) }))}
                      onChange={(value) => {
                        const next = hosts.find((h) => h === value);
                        if (!next || env === next) return;
                        setEnv(next);
                        setProjects([]);
                        setModel(null);
                        setMode("approval-required");
                        setError("");
                      }}
                    />
                  ) : (
                    <div className="flex min-h-7 items-center gap-1.5 text-sm">
                      <MonitorIcon className="size-4" />
                      <span className="truncate">{label(env)}</span>
                    </div>
                  )}
                </div>
                <BotAgentField
                  env={env}
                  projectId={projects.length === 1 ? projects[0]! : null}
                  value={model}
                  onChange={setModel}
                  mode={mode}
                  onModeChange={setMode}
                />
              </div>
              <div>
                <BotProjectsField key={env} env={env} selected={projects} onChange={setProjects} />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => setBrowsing(true)}
                >
                  <LayoutTemplateIcon />
                  {gt("Template")}
                </Button>
                <Button type="submit" size="sm" disabled={saving || !canSave || !name.trim()}>
                  {gt("Create")}
                  <kbd className="ml-1 text-xs opacity-65">{shortcut}</kbd>
                </Button>
              </div>
            </form>
          )}
        </div>
      </DialogPopup>
    </Dialog>
  );
}
