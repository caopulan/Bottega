import { useAtomValue } from "@effect/atom-react";
import {
  botWorkspaceChild,
  botWorkspaceProtectedFile,
  botWorkspaceTextFile,
} from "@t3tools/client-runtime/botWork";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, BotProfile } from "@t3tools/contracts";
import { useNavigation, StackActions } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View, Pressable } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { fileRoutePathSegments } from "../files/filePath";

type Location = { path: string; fresh: boolean };
type FileProps = { env: EnvironmentId; bot: Pick<BotProfile, "id" | "name">; initialFile?: string };
function WorkspaceEditor({
  env,
  bot,
  file,
  directory,
  close,
}: FileProps & { file: Location; directory: string; close: () => void }) {
  const gt = useGT();
  const [name, setName] = useState(""),
    [draft, setDraft] = useState<{ text: string; version: string | null } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmDelete, setConfirmDelete] = useState(false);
  const read = useEnvironmentQuery(
    file.fresh
      ? null
      : serverEnvironment.botWorkspaceRead({
          environmentId: env,
          input: { botId: bot.id, path: file.path },
        }),
  );
  const write = useAtomCommand(serverEnvironment.botWorkspaceWrite),
    canWrite = useAtomValue(serverEnvironment.botWorkspaceWrite.permissionAtom(env));
  const changed = !!draft && !file.fresh && draft.version !== read.data?.version;
  const path = file.fresh ? botWorkspaceChild(directory, name.trim()) : file.path;
  async function save(text: string | null) {
    if (busy || !canWrite || changed || !botWorkspaceTextFile(path)) return;
    setBusy(true);
    const result = await write({
      environmentId: env,
      input: {
        botId: bot.id,
        path,
        expectedVersion: draft?.version ?? read.data?.version ?? null,
        text,
      },
    });
    if (result._tag === "Failure") {
      setError(String(squashAtomCommandFailure(result)));
      read.refresh();
    } else close();
    setBusy(false);
  }
  return (
    <View className="gap-3">
      <Button label={gt("Files")} onPress={close} disabled={busy} />
      {file.fresh ? (
        <Input
          accessibilityLabel={gt("File name")}
          placeholder={gt("File name")}
          value={name}
          onChangeText={setName}
          autoCapitalize="none"
        />
      ) : (
        <Text selectable>{file.path}</Text>
      )}
      <Input
        accessibilityLabel={gt("File contents")}
        multiline
        className="min-h-32 rounded-lg border border-border p-3 text-foreground"
        value={draft?.text ?? read.data?.text ?? ""}
        editable={canWrite && !busy && (file.fresh || !!read.data)}
        onChangeText={(text) =>
          setDraft({ text, version: draft?.version ?? read.data?.version ?? null })
        }
      />
      {changed && (
        <Button
          label={gt("Reload current version")}
          onPress={() => {
            setDraft(null);
            setError("");
            read.refresh();
          }}
        />
      )}
      {canWrite && (
        <View className="flex-row flex-wrap gap-2">
          <Button
            tone="primary"
            label={gt("Save")}
            disabled={
              busy ||
              changed ||
              (!file.fresh && !draft) ||
              (file.fresh && (!name.trim() || !botWorkspaceTextFile(path)))
            }
            onPress={() => void save(draft?.text ?? read.data?.text ?? "")}
          />
          {!file.fresh &&
            read.data &&
            !botWorkspaceProtectedFile(path) &&
            (confirmDelete ? (
              <>
                <Button
                  label={gt("Confirm deletion")}
                  disabled={busy || changed}
                  onPress={() => void save(null)}
                />
                <Button label={gt("Cancel")} onPress={() => setConfirmDelete(false)} />
              </>
            ) : (
              <Button label={gt("Delete file")} onPress={() => setConfirmDelete(true)} />
            ))}
        </View>
      )}
      {!!(error || read.error) && (
        <Text accessibilityLiveRegion="polite">{error || read.error}</Text>
      )}
    </View>
  );
}
export function BotFiles({ env, bot, initialFile }: FileProps) {
  const gt = useGT(),
    nav = useNavigation(),
    projects = useProjects();
  const [directory, setDirectory] = useState(""),
    [cursors, setCursors] = useState<string[]>([]),
    [file, setFile] = useState<Location | null>(
      initialFile ? { path: initialFile, fresh: false } : null,
    );
  const q = useEnvironmentQuery(
    serverEnvironment.botWorkspaceList({
      environmentId: env,
      input: { botId: bot.id, directory, after: cursors.at(-1) },
    }),
  );
  const canWrite = useAtomValue(serverEnvironment.botWorkspaceWrite.permissionAtom(env));
  const folder = (next: string) => {
    setDirectory(next);
    setCursors([]);
    setFile(null);
  };
  if (file)
    return (
      <WorkspaceEditor
        key={file.path + String(file.fresh)}
        env={env}
        bot={bot}
        file={file}
        directory={directory}
        close={() => {
          setFile(null);
          q.refresh();
        }}
      />
    );
  return (
    <View className="gap-3">
      {q.data && (
        <>
          <Text selectable className="text-xs text-foreground-muted">
            {q.data.root}
          </Text>
          <Button
            size="compact"
            label={gt("Copy path")}
            onPress={() => void Clipboard.setStringAsync(q.data!.root)}
          />
        </>
      )}
      <Text className="font-t3-medium">{directory || gt("Files")}</Text>
      <View className="flex-row flex-wrap gap-2">
        {directory !== "" && (
          <Button
            label={gt("Parent folder")}
            onPress={() => folder(directory.split("/").slice(0, -1).join("/"))}
          />
        )}{" "}
        {canWrite && (
          <Button label={gt("New file")} onPress={() => setFile({ path: "", fresh: true })} />
        )}
        <Button label={gt("Refresh")} onPress={() => q.refresh()} />
      </View>
      {q.data?.entries.map((entry) => {
        const path = botWorkspaceChild(directory, entry.name),
          label = entry.projectId
            ? (projects.find((p) => p.environmentId === env && p.id === entry.projectId)?.title ??
              entry.name)
            : entry.name;
        return (
          <Pressable
            key={entry.name}
            accessibilityRole="button"
            className="min-h-12 justify-center border-b border-border"
            onPress={() => {
              if (entry.kind === "directory") folder(path);
              else if (botWorkspaceTextFile(path)) setFile({ path, fresh: false });
              else
                nav.dispatch(
                  StackActions.push("ThreadFile", {
                    environmentId: env,
                    cwd: q.data!.root,
                    projectName: bot.name,
                    path: fileRoutePathSegments(path),
                  }),
                );
            }}
          >
            <Text>
              {label}
              {entry.kind === "directory" ? "/" : ""}
            </Text>
          </Pressable>
        );
      })}
      {q.data?.entries.length === 0 && <Text>{gt("Empty folder")}</Text>}
      <View className="flex-row gap-2">
        {cursors.length > 0 && (
          <Button label={gt("Previous")} onPress={() => setCursors(cursors.slice(0, -1))} />
        )}{" "}
        {q.data?.next && (
          <Button label={gt("Next")} onPress={() => setCursors([...cursors, q.data!.next!])} />
        )}
      </View>
      {q.data?.previousHomes.map((threadId) => (
        <Button
          key={threadId}
          label={gt("Previous home chat")}
          onPress={() =>
            nav.dispatch(StackActions.push("Thread", { environmentId: env, threadId }))
          }
        />
      ))}
      {!!q.error && <Text accessibilityLiveRegion="polite">{q.error}</Text>}
    </View>
  );
}
