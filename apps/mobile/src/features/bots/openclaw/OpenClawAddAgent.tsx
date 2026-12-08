import { useAtomValue } from "@effect/atom-react";
import { suggestedOpenClawId } from "@renaissancemind/client-runtime/openClawChat";
import { openClawRoleTemplates } from "@renaissancemind/client-runtime/openClawRoleTemplates";
import {
  isOpenClawNewAgentId,
  openClawAllows,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { Menu } from "../../../components/ui/Menu";
import { Sheet } from "../../../components/ui/Sheet";
import { ThemedSwitch } from "../../../components/ui/ThemedSwitch";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { ChoiceRow } from "../../threads/ThreadSettingsRows";
import { OpenClawSkillsView } from "./OpenClawFiles";
import { Field, Notice, useOpenClawCommand, useOpenClawNavigation } from "./controls";

export function OpenClawAddAgent({
  env,
  directory,
}: {
  env: EnvironmentId;
  directory: typeof OpenClawDirectory.Type;
}) {
  const gt = useGT();
  const translate = useMessages();
  const go = useOpenClawNavigation(env);
  const create = useOpenClawCommand(env, serverEnvironment.openClawConfigure);
  const roleCommand = useOpenClawCommand(env, serverEnvironment.openClawManage);
  const allowed = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const canRole = useAtomValue(
    serverEnvironment.openClawManage.permissionAtom(env, { kind: "initializeRole" }),
  );
  const mayReadCatalog = useAtomValue(serverEnvironment.openClawSetSession.permissionAtom(env));
  const enhanced =
    useAtomValue(serverEnvironment.configValueAtom(env))?.openClawConversationControls === true;
  const [fallback] = useState(() => "bot-" + uuidv4().slice(0, 8));
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [model, setModel] = useState("");
  const [modelSearch, setModelSearch] = useState("");
  const [visibleModels, setVisibleModels] = useState(40);
  const [role, setRole] = useState("");
  const [editingId, setEditingId] = useState(false);
  const [editedId, setEditedId] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [skillsStep, setSkillsStep] = useState<"inherit" | "choose" | "edit">("inherit");
  const canChooseSkills =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env, { kind: "enableSkill" })) &&
    openClawAllows(directory.scopes, "admin");
  const [choosing, setChoosing] = useState(false);
  const bindingId = directory.bindingId;
  const agentId = created ?? editedId ?? suggestedOpenClawId(name, fallback, directory.agents);
  const source = directory.agents[0]?.id;
  const catalog = useEnvironmentQuery(
    mayReadCatalog && enhanced && bindingId && source
      ? serverEnvironment.openClawControls({
          environmentId: env,
          input: { bindingId, agentId: source, includeModels: true },
        })
      : null,
  );
  const issue =
    agentId && !isOpenClawNewAgentId(agentId)
      ? gt("Use a lowercase ID such as research or code-review.")
      : !created && directory.agents.some((a) => a.id === agentId)
        ? gt("An agent with this ID already exists.")
        : "";
  if (!allowed || !bindingId || !directory.canCreateAgent)
    return (
      <Notice
        text={
          directory.detail || gt("Connect a Gateway with administrator access to create a bot.")
        }
      />
    );
  const open = () => go({ view: "agent", bindingId, agentId });
  const finish = () => {
    const next = () => {
      if (skillsStep === "choose" && canChooseSkills) setSkillsStep("edit");
      else open();
    };
    if (!role.trim()) return next();
    void roleCommand.run({ kind: "initializeRole", bindingId, agentId, role: role.trim() }, next);
  };
  const busy = create.busy || roleCommand.busy;
  if (created && skillsStep === "edit")
    return (
      <View className="gap-3">
        <OpenClawSkillsView
          env={env}
          target={{ bindingId, agentId: created }}
          scopes={directory.scopes}
        />
        <Button label={gt("Open bot")} tone="primary" onPress={open} />
      </View>
    );

  const catalogModels = catalog.data?.models ?? [];
  const selectedEntry = catalogModels.find((entry) => entry.id === model);
  const selectedLabel = selectedEntry?.name || model || gt("Use Gateway default");
  const trimmedSearch = modelSearch.trim();
  const normalizedSearch = trimmedSearch.toLowerCase();
  const filteredModels = catalogModels.filter((entry) =>
    `${entry.name} ${entry.id}`.toLowerCase().includes(normalizedSearch),
  );
  const visibleCatalog = filteredModels.slice(0, visibleModels);
  const showDefaultRow =
    !trimmedSearch || gt("Use Gateway default").toLowerCase().includes(normalizedSearch);
  const showCustomModelRow =
    Boolean(trimmedSearch) && !catalogModels.some((entry) => entry.id === trimmedSearch);

  return (
    <View className="gap-3">
      <Field
        label={gt("Name")}
        value={name}
        onChangeText={setName}
        maxLength={180}
        editable={!created && !busy}
      />
      {enhanced && (
        <>
          <Field
            label={gt("Emoji")}
            value={emoji}
            onChangeText={setEmoji}
            maxLength={16}
            editable={!created && !busy}
          />

          <View className="gap-1.5">
            <AppText className="text-xs text-foreground-muted">{gt("Default model")}</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[gt("Default model"), selectedLabel].join(" · ")}
              disabled={Boolean(created) || busy}
              className="min-h-[44px] flex-row items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-grouped-card px-4 py-3 active:opacity-75 disabled:opacity-50"
              onPress={() => {
                setModelSearch("");
                setVisibleModels(40);
                setChoosing(true);
              }}
            >
              <View className="min-w-0 flex-1">
                <AppText
                  numberOfLines={1}
                  className={
                    model
                      ? "font-t3-medium text-base text-foreground"
                      : "text-base text-foreground-muted"
                  }
                >
                  {selectedLabel}
                </AppText>
                {selectedEntry ? (
                  <AppText numberOfLines={1} className="text-xs text-foreground-muted">
                    {selectedEntry.id}
                  </AppText>
                ) : null}
              </View>
              <SymbolView
                name="chevron.down"
                size={14}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            </Pressable>
          </View>

          {choosing && !created && (
            <Sheet title={gt("Default model")} onClose={() => setChoosing(false)}>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentInsetAdjustmentBehavior="automatic"
                contentContainerClassName="gap-3 pb-6"
              >
                <View className="px-4">
                  <AppTextInput
                    value={modelSearch}
                    onChangeText={(value) => {
                      setModelSearch(value);
                      setVisibleModels(40);
                    }}
                    accessibilityLabel={gt("Search models")}
                    placeholder={gt("Search models")}
                    maxLength={256}
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="rounded-xl border border-border-subtle bg-grouped-card px-3.5 py-2.5 text-base text-foreground"
                  />
                </View>

                {(showDefaultRow || visibleCatalog.length > 0 || showCustomModelRow) && (
                  <View className="mx-4 overflow-hidden rounded-2xl">
                    {showDefaultRow && (
                      <ChoiceRow
                        label={gt("Use Gateway default")}
                        selected={!model}
                        isLast={visibleCatalog.length === 0 && !showCustomModelRow}
                        onPress={() => {
                          setModel("");
                          setChoosing(false);
                        }}
                      />
                    )}
                    {visibleCatalog.map((entry, index) => (
                      <ChoiceRow
                        key={entry.id}
                        label={entry.name}
                        description={entry.id}
                        selected={entry.id === model}
                        isLast={index === visibleCatalog.length - 1 && !showCustomModelRow}
                        onPress={() => {
                          setModel(entry.id);
                          setChoosing(false);
                        }}
                      />
                    ))}
                    {showCustomModelRow && (
                      <ChoiceRow
                        label={gt("Use {model}", { model: trimmedSearch })}
                        selected={false}
                        isLast
                        onPress={() => {
                          setModel(trimmedSearch);
                          setChoosing(false);
                        }}
                      />
                    )}
                  </View>
                )}

                {filteredModels.length > visibleModels && (
                  <View className="px-4">
                    <Button
                      size="compact"
                      label={gt("Show more")}
                      onPress={() => setVisibleModels(visibleModels + 40)}
                    />
                  </View>
                )}
                {catalog.isPending && (
                  <View className="px-4">
                    <Notice text={gt("Loading…")} />
                  </View>
                )}
              </ScrollView>
            </Sheet>
          )}

          {(canRole || canChooseSkills) && !created && (
            <Button label={gt("Advanced")} onPress={() => setAdvanced(!advanced)} size="compact" />
          )}
          {advanced && canChooseSkills && !created && (
            <View className="min-h-[44px] flex-row items-center justify-between gap-2">
              <AppText className="flex-1 text-sm">{gt("Custom skill selection")}</AppText>
              <ThemedSwitch
                accessibilityLabel={gt("Custom skill selection")}
                value={skillsStep === "choose"}
                onValueChange={(checked) => setSkillsStep(checked ? "choose" : "inherit")}
              />
            </View>
          )}
          {advanced && canRole && !created && (
            <Menu
              title={gt("Role template")}
              accessibilityRole="button"
              accessibilityLabel={gt("Role template")}
              actions={openClawRoleTemplates.map((t) => ({ id: t.id, title: translate(t.name) }))}
              onPressAction={({ nativeEvent: { event } }) => {
                const t = openClawRoleTemplates.find((t) => t.id === event);
                if (t) {
                  setRole(translate(t.does));
                  if (!name.trim()) setName(translate(t.name));
                }
              }}
            >
              <View className="min-h-10 justify-center">
                <AppText className="text-sm text-accent">{gt("Role template")}</AppText>
              </View>
            </Menu>
          )}
          {canRole && (
            <Field
              label={gt("Role")}
              value={role}
              onChangeText={setRole}
              maxLength={4096}
              multiline
              editable={!busy}
            />
          )}
        </>
      )}
      {editingId ? (
        <Field
          label={gt("Agent ID")}
          value={agentId}
          onChangeText={(v) => setEditedId(v || null)}
          maxLength={64}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!created && !busy}
        />
      ) : (
        <Button
          label={[gt("Agent ID"), agentId].filter(Boolean).join(" · ")}
          size="compact"
          disabled={!!created || busy}
          onPress={() => setEditingId(true)}
        />
      )}
      <Notice
        text={issue || create.error || roleCommand.error || (created ? gt("Bot created") : null)}
      />
      <Button
        label={created ? gt("Save role") : gt("Create bot")}
        tone="primary"
        disabled={busy || !create.online || !name.trim() || !agentId || !!issue}
        onPress={() => {
          if (created) return finish();
          void create.run(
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
              finish();
            },
          );
        }}
      />
      {created && <Button label={gt("Open bot")} onPress={open} />}
    </View>
  );
}
