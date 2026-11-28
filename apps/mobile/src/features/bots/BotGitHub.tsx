import { TextReviewSettings } from "./TextReviewSettings";
import { useAtomValue } from "@effect/atom-react";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type {
  BotGitHubBinding,
  BotGitHubChange,
  BotProfile,
  EnvironmentId,
  ProjectId,
} from "@t3tools/contracts";
import * as Redacted from "effect/Redacted";
import { botCheckStatus } from "@t3tools/client-runtime/botWork";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
const failure = (r: AtomCommandResult<unknown, unknown>) =>
  r._tag === "Failure" ? String(squashAtomCommandFailure(r)) : "";
export function GitHubConnections({ env, bot }: { env: EnvironmentId; bot: BotProfile }) {
  const gt = useGT(),
    q = useEnvironmentQuery(
      serverEnvironment.botGitHubList({ environmentId: env, input: { botId: bot.id } }),
    );
  const can = useAtomValue(serverEnvironment.botGitHubConnect.permissionAtom(env)),
    connect = useAtomCommand(serverEnvironment.botGitHubConnect),
    change = useAtomCommand(serverEnvironment.botGitHubChange),
    getEndpoint = useAtomCommand(serverEnvironment.botGitHubWebhook);
  const projects = useProjects().filter(
    (p) => p.environmentId === env && bot.projectIds.includes(p.id),
  );
  const [pid, setPid] = useState<ProjectId | null>(projects.length === 1 ? projects[0]!.id : null),
    [repository, setRepo] = useState(""),
    [appId, setApp] = useState(""),
    [installationId, setInstallation] = useState(""),
    [key, setKey] = useState(""),
    [form, setForm] = useState(false),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const update = async (b: BotGitHubBinding, action: (typeof BotGitHubChange.Type)["action"]) =>
    setErr(
      failure(
        await change({
          environmentId: env,
          input: { botId: bot.id, bindingId: b.id, expectedRevision: b.revision, action },
        }),
      ),
    );
  const copy = async (b: BotGitHubBinding, secret: boolean) => {
    const r = await getEndpoint({ environmentId: env, input: { botId: bot.id, bindingId: b.id } });
    if (r._tag === "Failure") {
      setErr(failure(r));
      return;
    }
    await Clipboard.setStringAsync(
      secret ? Redacted.value(r.value.secret) : (r.value.url ?? r.value.path),
    );
    setErr(gt("Copied"));
  };
  return (
    <View className="gap-2 border-t border-border pt-3">
      <Text className="font-t3-medium">GitHub</Text>
      {q.data?.bindings.map((b) => (
        <View key={b.id} className="gap-2">
          <Text>
            {b.repository} · {"@" + b.appSlug + "[bot]"}
          </Text>
          <Text>{b.lastSync ?? gt("Waiting for first sync")}</Text>
          {b.issue && <Text>{b.issue}</Text>}
          <TextReviewSettings env={env} binding={b} />
          {can && (
            <View className="flex-row flex-wrap gap-2">
              <Button
                size="compact"
                label={gt("Sync now")}
                onPress={() => void update(b, "sync")}
              />
              <Button
                size="compact"
                label={b.enabled ? gt("Pause") : gt("Resume")}
                onPress={() => void update(b, b.enabled ? "pause" : "resume")}
              />
              <Button
                size="compact"
                label={gt("Copy webhook address")}
                onPress={() => void copy(b, false)}
              />
              <Button
                size="compact"
                label={gt("Copy signing secret")}
                onPress={() => void copy(b, true)}
              />
              <Button
                size="compact"
                label={
                  b.autoPublish
                    ? gt("Require confirmation before publishing")
                    : gt("Automatically publish after CI passes")
                }
                onPress={() =>
                  void update(b, b.autoPublish ? "disable_auto_publish" : "enable_auto_publish")
                }
              />
              <Button
                size="compact"
                label={gt("Disconnect")}
                onPress={() => void update(b, "disconnect")}
              />
            </View>
          )}
        </View>
      ))}
      {can && (
        <Button
          label={form ? gt("Close") : gt("Connect repository")}
          onPress={() => {
            setKey("");
            setForm(!form);
          }}
        />
      )}
      {can && form && (
        <>
          <View className="flex-row flex-wrap gap-2">
            {projects.map((p) => (
              <Button
                key={p.id}
                label={p.title}
                tone={pid === p.id ? "primary" : "secondary"}
                onPress={() => setPid(p.id)}
              />
            ))}
          </View>
          <Input
            placeholder={gt("GitHub repository")}
            value={repository}
            onChangeText={setRepo}
            autoCapitalize="none"
          />
          <Input
            placeholder={gt("App ID")}
            value={appId}
            onChangeText={setApp}
            keyboardType="numeric"
          />
          <Input
            placeholder={gt("Installation ID")}
            value={installationId}
            onChangeText={setInstallation}
            keyboardType="numeric"
          />
          <Input
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={gt("App private key (.pem)")}
            value={key}
            onChangeText={setKey}
          />
          <Button
            label={gt("Connect")}
            disabled={busy || !key || !pid || !repository || !appId || !installationId}
            onPress={async () => {
              if (!pid) return;
              setBusy(true);
              const r = await connect({
                environmentId: env,
                input: {
                  botId: bot.id,
                  projectId: pid,
                  repository: repository.trim(),
                  appId,
                  installationId,
                  privateKey: Redacted.make(key.replaceAll("\\n", "\n")),
                },
              });
              setBusy(false);
              setErr(failure(r));
              if (r._tag === "Success") {
                setKey("");
                setForm(false);
              }
            }}
          />
        </>
      )}
      {err || q.error ? <Text>{err || q.error}</Text> : null}
    </View>
  );
}
export function GitHubReview({
  env,
  botId,
  itemId,
}: {
  env: EnvironmentId;
  botId: string;
  itemId: string;
}) {
  const gt = useGT(),
    q = useEnvironmentQuery(
      serverEnvironment.botGitHubReview({ environmentId: env, input: { botId, itemId } }),
    ),
    r = q.data?.review;
  const messages = useMessages();
  const canEdit = useAtomValue(serverEnvironment.botGitHubDraft.permissionAtom(env)),
    canPub = useAtomValue(serverEnvironment.botGitHubPublish.permissionAtom(env));
  const save = useAtomCommand(serverEnvironment.botGitHubDraft),
    publish = useAtomCommand(serverEnvironment.botGitHubPublish);
  const [draft, setDraft] = useState<{
      text: string;
      head: string;
      base: string;
      rev: number;
    } | null>(null),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  if (!r) return null;
  const target = {
    botId,
    itemId,
    baseSha: r.baseSha,
    headSha: r.headSha,
    draftRevision: r.draftRevision,
  };
  const stale =
    draft &&
    (draft.rev !== r.draftRevision || draft.base !== r.baseSha || draft.head !== r.headSha);
  return (
    <View className="gap-2">
      <Text className="font-t3-medium">
        {r.repository} #{r.number}
      </Text>
      <Text selectable>
        {gt("CI")} · {botCheckStatus(r.checks, messages)} · {r.headSha.slice(0, 9)}
      </Text>
      {r.publisher && <Text>{gt("Posting as {account}", { account: r.publisher + "[bot]" })}</Text>}
      <Input
        multiline
        accessibilityLabel={gt("GitHub comment draft")}
        className="min-h-20 rounded-lg border border-border p-3"
        editable={canEdit && !r.closed && r.publishState === "draft"}
        value={draft?.text ?? r.draft}
        onChangeText={(v) =>
          setDraft((old) => ({
            text: v,
            base: old?.base ?? r.baseSha,
            head: old?.head ?? r.headSha,
            rev: old?.rev ?? r.draftRevision,
          }))
        }
      />
      {stale && <Button label={gt("Load current draft")} onPress={() => setDraft(null)} />}
      {draft && canEdit && (
        <Button
          label={gt("Save draft")}
          disabled={!!stale || !draft.text.trim() || busy}
          onPress={async () => {
            setBusy(true);
            const v = await save({ environmentId: env, input: { ...target, text: draft.text } });
            setBusy(false);
            setErr(failure(v));
            if (v._tag === "Success") setDraft(null);
          }}
        />
      )}
      {r.commentUrl ? (
        <Button
          label={gt("Open published comment")}
          onPress={() => {
            if (r.commentUrl) void tryOpenExternalUrl(r.commentUrl);
          }}
        />
      ) : (
        canPub &&
        r.publisher && (
          <Button
            label={r.unconfirmed ? gt("Check published comment") : gt("Publish to GitHub")}
            tone="primary"
            disabled={busy || !!draft || (!r.unconfirmed && (!r.draft || r.closed))}
            onPress={async () => {
              setBusy(true);
              const v = await publish({ environmentId: env, input: target });
              setBusy(false);
              setErr(failure(v));
            }}
          />
        )
      )}
      {r.history.length > 0 && <Text>{gt("Previous reviews")}</Text>}
      {r.history.map((h) => (
        <View key={h.at + h.headSha}>
          <Text selectable>{h.headSha}</Text>
          <Text selectable>{h.draft}</Text>
        </View>
      ))}
      {err && <Text>{err}</Text>}
    </View>
  );
}
