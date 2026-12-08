import { useAtomValue } from "@effect/atom-react";
import {
  AuthFilesystemReadScope,
  openClawAllows,
  type EnvironmentId,
  type OpenClawFile,
  type OpenClawFileInput,
} from "@renaissancemind/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useEnvironmentScope } from "../../../state/session";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { Field, Loading, Notice, useOpenClawCommand, type AgentRef } from "./controls";

type FileRef = typeof OpenClawFileInput.Type.file;
type FileData = typeof OpenClawFile.Type;

export function OpenClawFileView({
  env,
  target,
  file,
  scopes,
}: {
  env: EnvironmentId;
  target: AgentRef;
  file: FileRef;
  scopes: readonly string[];
}) {
  const canRead = useEnvironmentScope(env, AuthFilesystemReadScope);
  const gt = useGT(),
    q = useEnvironmentQuery(
      canRead
        ? serverEnvironment.openClawFile({ environmentId: env, input: { ...target, file } })
        : null,
    );
  const save = useOpenClawCommand(env, serverEnvironment.openClawManage);
  const canWrite =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env, { kind: "saveFile" })) &&
    openClawAllows(scopes, "admin");
  const [edit, setEdit] = useState<{ base: FileData; content: string } | null>(null);
  const label = file.kind === "memory" ? "MEMORY.md" : "SKILL.md";
  if (!canRead) return <Notice text={gt("File access is required to open this document.")} />;
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />;
  const latest = q.data;
  const changed =
    !!edit && (edit.base.revision !== latest.revision || edit.base.workspace !== latest.workspace);
  return edit ? (
    <View className="gap-2">
      <Field
        label={label}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        editable={!save.busy}
        className="min-h-56 max-h-80 font-mono"
        textAlignVertical="top"
        maxLength={128_000}
        value={edit.content}
        onChangeText={(content) => setEdit({ ...edit, content })}
      />
      {changed && <Notice text={gt("This file changed in OpenClaw. Reload it before saving.")} />}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={gt("Save")}
          tone="primary"
          loading={save.busy}
          disabled={
            !save.online ||
            !canWrite ||
            !latest.editable ||
            changed ||
            edit.content === edit.base.content
          }
          onPress={() =>
            void save.run(
              {
                ...target,
                kind: "saveFile",
                file,
                content: edit.content,
                revision: edit.base.revision,
                workspace: edit.base.workspace,
              },
              () => {
                setEdit(null);
                q.refresh();
              },
            )
          }
        />
        {changed && (
          <Button
            label={gt("Reload")}
            onPress={() => setEdit({ base: latest, content: latest.content })}
          />
        )}
        <Button label={gt("Cancel")} disabled={save.busy} onPress={() => setEdit(null)} />
      </View>
      <Notice text={save.error} />
    </View>
  ) : (
    <View className="gap-2">
      <AppText className="font-t3-semibold">{label}</AppText>
      {latest.content ? (
        <AppText selectable>{latest.content}</AppText>
      ) : (
        <Notice text={gt("This file is empty.")} />
      )}
      {canWrite && latest.editable && (
        <Button
          label={gt("Edit")}
          onPress={() => setEdit({ base: latest, content: latest.content })}
        />
      )}
    </View>
  );
}

export function OpenClawSkillsView({
  env,
  target,
  scopes,
}: {
  env: EnvironmentId;
  target: AgentRef;
  scopes: readonly string[];
}) {
  const gt = useGT();
  const [opened, setOpened] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSkills({ environmentId: env, input: target }),
  );
  const canManage =
    useAtomValue(serverEnvironment.openClawManage.permissionAtom(env)) &&
    openClawAllows(scopes, "admin");
  const change = useOpenClawCommand(env, serverEnvironment.openClawManage);
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />;
  return (
    <View className="gap-3">
      <Notice text={change.error} />
      <Field label={gt("Search skills")} value={search} onChangeText={setSearch} />
      {q.data.customSelection !== undefined && (
        <AppText>
          {q.data.customSelection ? gt("Custom skill selection") : gt("Inherited skills")}
        </AppText>
      )}
      {q.data.customSelection && canManage && (
        <Button
          size="compact"
          label={gt("Restore inherited skills")}
          disabled={!change.online || change.busy}
          onPress={() => void change.run({ ...target, kind: "inheritSkills" })}
        />
      )}
      {!q.data.skills.length && <Notice text={gt("No skills found.")} />}
      {q.data.skills
        .filter((s) =>
          (s.name + " " + s.description).toLowerCase().includes(search.trim().toLowerCase()),
        )
        .map((s) => (
          <View key={s.key} className="gap-1 border-b border-border pb-3">
            <View className="flex-row items-center gap-2">
              <AppText className="flex-1 font-t3-medium">{s.name}</AppText>
              <AppText className="text-xs text-foreground-muted">
                {s.enabled ? gt("Enabled") : gt("Disabled")}
              </AppText>
            </View>
            {!!s.description && <Notice text={s.description} />}
            <View className="flex-row flex-wrap gap-2">
              <Button
                label={opened === s.key ? gt("Close") : gt("Instructions")}
                onPress={() => setOpened(opened === s.key ? null : s.key)}
              />
              {canManage && (
                <Button
                  label={s.enabled ? gt("Disable") : gt("Enable")}
                  disabled={change.busy}
                  onPress={() =>
                    void change.run(
                      { ...target, kind: "enableSkill", key: s.key, enabled: !s.enabled },
                      () => q.refresh(),
                    )
                  }
                />
              )}
            </View>
            {opened === s.key && (
              <OpenClawFileView
                env={env}
                target={target}
                file={{ kind: "skill", key: s.key }}
                scopes={scopes}
              />
            )}
          </View>
        ))}
    </View>
  );
}
