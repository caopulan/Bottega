import { useAtomValue } from "@effect/atom-react";
import { type EnvironmentId, type ProjectId, type ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { Button } from "../../../components/ui/Button";
import { useProjects } from "../../../state/entities";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { uuidv4 } from "../../../lib/uuid";
import {
  Field,
  Notice,
  useOpenClawCommand,
  useOpenClawNavigation,
  type AgentRef,
} from "./controls";

export function OpenClawSourceCards({ env, threadId }: { env: EnvironmentId; threadId: ThreadId }) {
  const gt = useGT(),
    go = useOpenClawNavigation(env);
  const [expanded, setExpanded] = useState(false);
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSource({ environmentId: env, input: { threadId } }),
  );
  const items = q.data?.items;
  if (!items?.length) return null;
  const status = {
    pending: gt("Queued"),
    running: gt("Running"),
    needs_you: gt("Needs you"),
    done: gt("Completed"),
    stopped: gt("Stopped"),
    failed: gt("Failed"),
    unavailable: gt("Unavailable"),
  };
  return (
    <View className="gap-1 pb-1">
      <ScrollView className="max-h-40" keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {(expanded ? items : items.slice(0, 1)).map((i) => (
          <Pressable
            key={i.id}
            accessibilityRole="button"
            className="min-h-[44px] android:min-h-[48px] justify-center rounded-lg bg-subtle px-3 py-1.5"
            onPress={() =>
              go({
                view: "chat",
                bindingId: i.bindingId,
                agentId: i.agentId,
                sessionKey: i.sessionKey,
                title: i.title,
              })
            }
          >
            <AppText numberOfLines={1} className="font-t3-medium text-sm">
              {i.title}
            </AppText>
            <AppText numberOfLines={2} className="text-xs text-foreground-muted">
              {["OpenClaw", status[i.status], i.preview].filter(Boolean).join(" · ")}
            </AppText>
          </Pressable>
        ))}
      </ScrollView>
      {items.length > 1 && (
        <Button
          tone="text"
          label={
            expanded ? gt("Show less") : gt("All {count} assignments", { count: items.length })
          }
          onPress={() => setExpanded(!expanded)}
        />
      )}
    </View>
  );
}

export function OpenClawProjectAssignment({
  env,
  projectId,
  threadId,
  target,
  name,
  initial,
  hasAttachments,
  close,
  sent,
}: {
  env: EnvironmentId;
  projectId: ProjectId;
  threadId: ThreadId;
  target: AgentRef;
  name: string;
  initial: string;
  hasAttachments: boolean;
  close: () => void;
  sent: () => void;
}) {
  const gt = useGT(),
    command = useOpenClawCommand(env, serverEnvironment.openClawAssign);
  const can = useAtomValue(serverEnvironment.openClawAssign.permissionAtom(env));
  const project = useProjects().find((p) => p.environmentId === env && p.id === projectId);
  const [text, setText] = useState(initial),
    [requestId, setRequestId] = useState(uuidv4);
  return (
    <View className="gap-2 rounded-xl border border-border bg-screen p-3">
      <AppText className="font-t3-medium">{gt("{name} · OpenClaw", { name })}</AppText>
      <Notice text={gt("Project workspace: {project}", { project: project?.title ?? projectId })} />
      <Field
        label={gt("Assignment")}
        multiline
        value={text}
        maxLength={32_000}
        editable={!command.busy}
        onChangeText={(v) => {
          setText(v);
          setRequestId(uuidv4());
        }}
      />
      {hasAttachments && (
        <Notice
          text={gt(
            "This assignment sends the instructions and project workspace. Attachments stay in your draft.",
          )}
        />
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={gt("Assign")}
          tone="primary"
          loading={command.busy}
          disabled={!command.online || !can || !text.trim()}
          onPress={() =>
            void command.run(
              {
                ...target,
                projectId,
                sourceThreadId: threadId,
                instruction: text.trim(),
                requestId,
              },
              sent,
            )
          }
        />
        <Button label={gt("Cancel")} disabled={command.busy} onPress={close} />
      </View>
      <Notice text={command.error} />
    </View>
  );
}
