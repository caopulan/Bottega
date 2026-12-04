import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import {
  botIdentityTemplates,
  botProjectChoices,
  newBotAppearance,
  pickableBotMascots,
} from "@t3tools/client-runtime/botCreation";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  BOT_TILE_COLORS,
  offersBots,
  type BotAppearance,
  type BotProfile,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type RuntimeMode,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { createModelSelection } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Image, Modal, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import {
  buildModelOptions,
  groupByProvider,
  resolveDefaultableModelSelection,
  resolveNewTaskModelSelection,
} from "../../lib/modelOptions";
import { resolveProviderOptionDescriptors } from "../../lib/providerOptions";
import { uuidv4 } from "../../lib/uuid";
import { useProjects, useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ThreadSettingsPickerScreen } from "../threads/ThreadSettingsSheet";
import { BotMarkdownFile } from "./BotMarkdownFile";
import { BotRemoval } from "./BotRemoval";
import { botMascots } from "./botMascots";

type Picker = "agent" | "projects" | "computer" | "picture" | "templates";

export function BotProfileEditor({
  initialEnv,
  bot,
}: {
  initialEnv: EnvironmentId;
  bot?: BotProfile;
}) {
  const gt = useGT(),
    m = useMessages(),
    nav = useNavigation();
  const { environments } = useEnvironments(),
    allProjects = useProjects();
  const [env, setEnv] = useState(initialEnv);
  const config = useEnvironmentServerConfig(env);
  const [id] = useState(() => bot?.id ?? uuidv4()),
    [revision] = useState(bot?.revision ?? 0);
  const [name, setName] = useState(bot?.name ?? ""),
    [purpose, setPurpose] = useState(bot?.purpose ?? "");
  const [appearance, setAppearance] = useState<BotAppearance | undefined>(() =>
    bot ? bot.appearance : newBotAppearance(id),
  );
  const [selected, setSelected] = useState<readonly ProjectId[]>(bot?.projectIds ?? []);
  const [model, setModel] = useState<ModelSelection | null>(bot?.modelSelection ?? null);
  const [mode, setMode] = useState<RuntimeMode>(bot?.runtimeMode ?? "approval-required");
  const [skillText, setSkillText] = useState(bot?.skills.join("\n") ?? ""),
    [life, setLife] = useState<BotProfile["lifecycle"]>(bot?.lifecycle ?? "active"),
    [pin, setPin] = useState(bot?.pinned ?? false);
  const [picker, setPicker] = useState<Picker | null>(null),
    [query, setQuery] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    pending = useRef(false);
  const save = useAtomCommand(serverEnvironment.botsSave),
    can = useAtomValue(serverEnvironment.botsSave.permissionAtom(env));
  const eligible = environments.filter(
    (e) => e.connection.phase === "connected" && offersBots(e.serverConfig),
  );
  const hostLabel = environments.find((e) => e.environmentId === env)?.label ?? env;
  const projectId = selected.length === 1 ? selected[0]! : null;
  const project = allProjects.find((p) => p.environmentId === env && p.id === projectId);
  const inherited = config
    ? resolveProjectSettings(config.settings, projectId, project).settings.defaultModelSelection
    : null;
  const models = buildModelOptions(config, model ?? inherited, undefined, projectId);
  const shown = resolveNewTaskModelSelection({
    draftSelection: model,
    projectDefaultSelection: resolveDefaultableModelSelection(config, inherited, projectId),
    stickySelection: null,
    modelOptions: models,
  });
  const active = models.find(
    (o) => o.selection.instanceId === shown?.instanceId && o.selection.model === shown.model,
  );
  const projects = botProjectChoices(
    allProjects,
    env,
    config?.scratchWorkspaceRoot,
    selected,
    query,
  );
  const close = () => {
    setPicker(null);
    setQuery("");
  };
  const saveBot = async () => {
    if (!can || pending.current || !name.trim()) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const result = await save({
      environmentId: env,
      input: {
        botId: id,
        expectedRevision: revision,
        name: name.trim(),
        purpose,
        projectIds: selected,
        modelSelection: model,
        runtimeMode: mode,
        pinned: pin,
        lifecycle: life,
        ...(config?.botAppearance && appearance ? { appearance } : {}),
        ...(bot
          ? {
              skills: skillText
                .split(/[,\n]/)
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      },
    });
    pending.current = false;
    setBusy(false);
    if (result._tag === "Failure") {
      setError(String(squashAtomCommandFailure(result)));
      return;
    }
    if (bot) nav.goBack();
    else
      nav.dispatch(
        StackActions.replace("BotWorkspace", { environmentId: env, botId: result.value.id }),
      );
  };
  const titles = {
    agent: gt("Agent"),
    projects: gt("Projects"),
    computer: gt("Computer"),
    picture: gt("Bot picture"),
    templates: gt("Bot templates"),
  };
  return (
    <>
      <View className="flex-row items-center gap-3">
        {config?.botAppearance && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Change bot picture")}
            onPress={() => {
              if (!appearance) setAppearance(newBotAppearance(id));
              setPicker("picture");
            }}
            className="size-16 items-center justify-center overflow-hidden rounded-2xl bg-surface"
            style={appearance ? { backgroundColor: appearance.color } : undefined}
          >
            {appearance ? (
              <Image
                source={botMascots[appearance.mascot]}
                resizeMode="contain"
                className="size-16"
              />
            ) : (
              <Text>{name.slice(0, 1)}</Text>
            )}
          </Pressable>
        )}
        <Input
          accessibilityLabel={gt("Name")}
          placeholder={gt("Name")}
          value={name}
          onChangeText={setName}
          maxLength={100}
          className="flex-1 py-2 font-t3-semibold text-2xl text-foreground"
        />
      </View>
      <Input
        accessibilityLabel={gt("Identity")}
        placeholder={gt("Who it is and what it does")}
        multiline
        maxLength={12288}
        value={purpose}
        onChangeText={setPurpose}
        textAlignVertical="top"
        className="min-h-28 rounded-lg border border-border p-3 text-foreground"
      />
      <View className="flex-row gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-xs text-foreground-muted">{gt("Computer")}</Text>
          {bot || eligible.length < 2 ? (
            <Text className="py-2 text-sm text-foreground">{hostLabel}</Text>
          ) : (
            <Button label={hostLabel} onPress={() => setPicker("computer")} />
          )}
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-xs text-foreground-muted">{gt("Agent")}</Text>
          <Button
            label={active?.shortName ?? active?.label ?? shown?.model ?? gt("Project default")}
            accessibilityLabel={gt("Choose provider and model")}
            onPress={() => setPicker("agent")}
          />
        </View>
      </View>
      <Button
        label={selected.length ? gt("Projects") + " · " + selected.length : gt("Projects")}
        onPress={() => setPicker("projects")}
      />
      {model && (
        <Button size="compact" label={gt("Use project default")} onPress={() => setModel(null)} />
      )}
      {bot && (
        <>
          <BotMarkdownFile
            filename="SOUL.md"
            value={purpose}
            disabled={!can}
            onImport={setPurpose}
          />
          <Text>{gt("Required skills")}</Text>
          <Input
            accessibilityLabel={gt("Required skills")}
            placeholder={gt("Skill names, one per line")}
            multiline
            value={skillText}
            onChangeText={setSkillText}
            className="rounded-lg border border-border p-3 text-foreground"
          />
          <Button label={pin ? gt("Unpin bot") : gt("Pin bot")} onPress={() => setPin(!pin)} />
          <View className="flex-row flex-wrap gap-2">
            {(["active", "paused", "archived"] as const).map((v, i) => (
              <Button
                key={v}
                label={[gt("Active"), gt("Paused"), gt("Archived")][i]!}
                tone={life === v ? "primary" : "secondary"}
                onPress={() => setLife(v)}
              />
            ))}
          </View>
        </>
      )}
      {error && (
        <Text accessibilityLiveRegion="polite" className="text-foreground">
          {error}
        </Text>
      )}
      <View className="flex-row items-center justify-between border-t border-border pt-3">
        {!bot && <Button label={gt("Template")} onPress={() => setPicker("templates")} />}
        <Button
          tone="primary"
          disabled={!can || busy || !name.trim()}
          label={bot ? gt("Save") : gt("Create")}
          onPress={() => void saveBot()}
        />
      </View>
      {bot?.lifecycle === "archived" && (
        <BotRemoval
          env={env}
          bot={bot}
          done={() => nav.dispatch(StackActions.replace("BotWorkspace", { environmentId: env }))}
        />
      )}
      {picker && (
        <Modal visible presentationStyle="pageSheet" animationType="slide" onRequestClose={close}>
          {picker === "agent" ? (
            <ThreadSettingsPickerScreen
              environmentId={env}
              projectId={projectId}
              cwd={null}
              providerGroups={groupByProvider(models)}
              selectedModel={shown}
              prompt={purpose}
              onPromptChange={setPurpose}
              onSelectModel={(o) => setModel(o.selection)}
              optionDescriptors={resolveProviderOptionDescriptors({
                capabilities: active?.capabilities,
                selections: shown?.options,
              })}
              onUpdateOptionSelections={(options) => {
                if (shown) setModel(createModelSelection(shown.instanceId, shown.model, options));
              }}
              runtimeMode={mode}
              onUpdateRuntimeMode={setMode}
              onClose={close}
            />
          ) : (
            <SafeAreaView className="flex-1 bg-screen" edges={["bottom"]}>
              <AppBar title={titles[picker]} onBack={close} />
              <ScreenScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerClassName="gap-2 px-4 py-3"
              >
                {(picker === "projects" || picker === "templates") && (
                  <Input
                    accessibilityLabel={
                      picker === "projects" ? gt("Search projects") : gt("Search templates")
                    }
                    placeholder={
                      picker === "projects" ? gt("Search projects") : gt("Search templates")
                    }
                    value={query}
                    onChangeText={setQuery}
                    className="rounded-lg border border-border p-3 text-foreground"
                  />
                )}
                {picker === "projects" && (
                  <>
                    {projects.map((p) => (
                      <Pressable
                        key={p.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected.includes(p.id) }}
                        onPress={() =>
                          setSelected(
                            selected.includes(p.id)
                              ? selected.filter((id) => id !== p.id)
                              : [...selected, p.id],
                          )
                        }
                        className="min-h-12 flex-row items-center gap-2 border-b border-border py-2"
                      >
                        <View className="flex-1">
                          <Text className="text-base text-foreground">{p.title}</Text>
                          <Text numberOfLines={1} className="text-xs text-foreground-muted">
                            {p.workspaceRoot}
                          </Text>
                        </View>
                        {selected.includes(p.id) && <Text>✓</Text>}
                      </Pressable>
                    ))}
                    {!projects.length && <Text>{gt("No projects found")}</Text>}
                  </>
                )}
                {picker === "templates" &&
                  botIdentityTemplates
                    .filter((t) =>
                      (m(t.name) + " " + m(t.line))
                        .toLocaleLowerCase()
                        .includes(query.trim().toLocaleLowerCase()),
                    )
                    .map((t) => (
                      <Pressable
                        key={t.id}
                        accessibilityRole="button"
                        className="min-h-12 flex-row items-center gap-3 py-1"
                        onPress={() => {
                          setName(m(t.name));
                          setPurpose(m(t.does));
                          setAppearance({
                            ...(appearance ?? newBotAppearance(id)),
                            mascot: t.mascot,
                          });
                          close();
                        }}
                      >
                        <Image
                          source={botMascots[t.mascot]}
                          className="size-10 rounded-lg bg-surface"
                        />
                        <View className="min-w-0 flex-1">
                          <Text className="font-t3-medium text-foreground">{m(t.name)}</Text>
                          <Text className="text-xs text-foreground-muted">{m(t.line)}</Text>
                        </View>
                      </Pressable>
                    ))}
                {picker === "computer" &&
                  eligible.map((e) => (
                    <BotHostButton
                      key={e.environmentId}
                      env={e.environmentId}
                      label={e.label}
                      onPress={() => {
                        if (env !== e.environmentId) {
                          setEnv(e.environmentId);
                          setSelected([]);
                          setModel(null);
                          setMode("approval-required");
                        }
                        close();
                      }}
                    />
                  ))}
                {picker === "picture" && appearance && (
                  <>
                    <View className="flex-row flex-wrap gap-2">
                      {pickableBotMascots.map((mascot) => (
                        <Pressable
                          key={mascot}
                          accessibilityRole="radio"
                          accessibilityLabel={mascot}
                          accessibilityState={{ checked: mascot === appearance.mascot }}
                          onPress={() => setAppearance({ ...appearance, mascot })}
                          style={{ backgroundColor: appearance.color }}
                          className="size-12 overflow-hidden rounded-lg"
                        >
                          <Image source={botMascots[mascot]} className="size-12" />
                        </Pressable>
                      ))}
                    </View>
                    <Text className="mt-3 text-xs text-foreground-muted">
                      {gt("Background color")}
                    </Text>
                    <View className="flex-row flex-wrap gap-2">
                      {BOT_TILE_COLORS.map((color) => (
                        <Pressable
                          key={color}
                          accessibilityRole="radio"
                          accessibilityLabel={color}
                          accessibilityState={{ checked: color === appearance.color }}
                          onPress={() => setAppearance({ ...appearance, color })}
                          className="size-11 items-center justify-center rounded-full border border-border"
                          style={{ backgroundColor: color }}
                        >
                          {color === appearance.color && (
                            <Text className="rounded-full bg-screen px-1 text-foreground">✓</Text>
                          )}
                        </Pressable>
                      ))}
                    </View>
                  </>
                )}
              </ScreenScrollView>
            </SafeAreaView>
          )}
        </Modal>
      )}
    </>
  );
}

function BotHostButton({
  env,
  label,
  onPress,
}: {
  env: EnvironmentId;
  label: string;
  onPress: () => void;
}) {
  const can = useAtomValue(serverEnvironment.botsSave.permissionAtom(env));
  return can ? <Button label={label} onPress={onPress} /> : null;
}
