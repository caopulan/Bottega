import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  ChatAttachment,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { prepareTurnAttachments } from "../../lib/attachmentUpload";
import type { DraftComposerAttachment } from "../../lib/composerImages";
import { uuidv4 } from "../../lib/uuid";
import { uploadComposerAttachmentShared } from "../../state/composer-attachment-uploads";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

const decodeAttachments = Schema.decodeUnknownSync(Schema.Array(ChatAttachment));

export function SourceWork({ env, threadId }: { env: EnvironmentId; threadId: ThreadId }) {
  const gt = useGT(),
    nav = useNavigation();
  const q = useEnvironmentQuery(
    serverEnvironment.botWorkSource({ environmentId: env, input: { threadId } }),
  );
  return (
    <>
      {q.data?.items.map((i) => (
        <Button
          key={i.id}
          size="compact"
          tone="text"
          label={[
            gt("Bot work"),
            i.title,
            {
              queued: gt("Queued"),
              running: gt("Running"),
              waiting: gt("Waiting"),
              needs_you: gt("Needs you"),
              done: gt("Completed"),
              cancelled: gt("Cancelled"),
              stopping: gt("Stopping"),
            }[i.state],
            i.preview,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() =>
            nav.dispatch(
              StackActions.push("BotWorkspace", {
                environmentId: env,
                botId: i.botId,
                itemId: i.id,
              }),
            )
          }
        />
      ))}
    </>
  );
}
export function BotComposerWork(props: {
  env: EnvironmentId;
  projectId: ProjectId;
  threadId: ThreadId;
  botId: string;
  name: string;
  text: string;
  attachments: readonly DraftComposerAttachment[];
  close: () => void;
  sent: (ids: ReadonlySet<string>) => void;
}) {
  const gt = useGT(),
    [message, setMessage] = useState(props.text),
    [key, setKey] = useState(uuidv4),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const [selected, setSelected] = useState(() => new Set(props.attachments.map((a) => a.id)));
  const project = useProjects().find(
    (p) => p.environmentId === props.env && p.id === props.projectId,
  );
  const send = useAtomCommand(serverEnvironment.botWorkSubmit),
    can = useAtomValue(serverEnvironment.botWorkSubmit.permissionAtom(props.env));
  const submit = async () => {
    if (!can || busy || !message.trim()) return;
    setBusy(true);
    try {
      const prepared = await Effect.runPromise(
        prepareTurnAttachments({
          environmentId: props.env,
          attachments: props.attachments.filter((a) => selected.has(a.id)),
          supportsImageUploads: true,
          uploadAttachment: (a) => uploadComposerAttachmentShared(props.env, a),
        }),
      );
      if (prepared.status !== "ready") {
        setBusy(false);
        return;
      }
      const r = await send({
        environmentId: props.env,
        input: {
          botId: props.botId,
          projectId: props.projectId,
          sourceThreadId: props.threadId,
          instruction: message,
          requestId: key,
          attachments: decodeAttachments(prepared.attachments),
        },
      });
      if (r._tag === "Success") props.sent(selected);
      else setErr(String(squashAtomCommandFailure(r)));
    } catch (e) {
      setErr(String(e));
    }
    setBusy(false);
  };
  return (
    <View className="gap-2 rounded-lg border border-border bg-screen p-3">
      <Text className="font-t3-medium">{props.name}</Text>
      <Text className="text-sm text-foreground-muted">
        {gt("Project")} · {project?.title ?? props.projectId}
      </Text>
      <Input
        multiline
        accessibilityLabel={gt("Assign work")}
        value={message}
        onChangeText={(v) => {
          setMessage(v);
          setKey(uuidv4());
        }}
      />
      <View className="flex-row flex-wrap gap-2">
        {props.attachments.map((a) => (
          <Button
            key={a.id}
            label={a.name}
            tone={selected.has(a.id) ? "primary" : "secondary"}
            size="compact"
            onPress={() => {
              const ids = new Set(selected);
              if (ids.has(a.id)) ids.delete(a.id);
              else ids.add(a.id);
              setSelected(ids);
              setKey(uuidv4());
            }}
          />
        ))}
      </View>
      {err ? <Text>{err}</Text> : null}
      <View className="flex-row gap-2">
        <Button
          label={gt("Assign")}
          disabled={!can || busy || !message.trim()}
          tone="primary"
          onPress={() => void submit()}
        />
        <Button label={gt("Cancel")} disabled={busy} onPress={props.close} />
      </View>
    </View>
  );
}
