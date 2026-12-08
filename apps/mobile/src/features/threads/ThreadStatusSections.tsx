import { useAtomValue } from "@effect/atom-react";
import { formatAttachmentSize } from "@renaissancemind/client-runtime/state/attachments";
import {
  findLatestTaskList,
  type TaskListPlan,
} from "@renaissancemind/client-runtime/state/taskList";
import type { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useQuietThreadStructure } from "../../state/use-thread-detail";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useEnvironments } from "../../state/environments";

const percent = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 100);

function TaskList({ plan }: { readonly plan: TaskListPlan }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const done = plan.steps.filter((step) => step.status === "completed").length;
  const current =
    plan.steps.find((step) => step.status === "running") ??
    plan.steps.find((step) => step.status === "pending");
  return (
    <View className="gap-2 border-b border-border py-4">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        className="min-h-8 flex-row items-center gap-2"
        onPress={() => setExpanded((value) => !value)}
      >
        <Text
          accessibilityRole="header"
          className="flex-1 text-sm font-t3-semibold text-foreground"
        >
          {gt("Tasks")}
        </Text>
        <Text className="text-xs text-foreground-muted">
          {done}/{plan.steps.length}
        </Text>
        <SymbolView
          name={expanded ? "chevron.up" : "chevron.down"}
          size={12}
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
      {(expanded ? plan.steps : current ? [current] : []).map((step) => (
        <View key={step.id} className="flex-row items-start gap-2">
          <SymbolView
            name={step.status === "completed" ? "checkmark.circle" : "circle"}
            size={13}
            tintColorClassName={
              step.status === "completed" ? "accent-success-foreground" : "accent-foreground-muted"
            }
          />
          <Text
            className={
              step.status === "completed"
                ? "min-w-0 flex-1 text-sm text-foreground-muted line-through"
                : "min-w-0 flex-1 text-sm text-foreground"
            }
          >
            {step.text}
          </Text>
        </View>
      ))}
      {!expanded && !current ? (
        <Text className="text-sm text-foreground-muted">{gt("All done")}</Text>
      ) : null}
    </View>
  );
}

function LoadRow(props: { readonly label: string; readonly value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-4">
      <Text className="text-sm text-foreground-muted">{props.label}</Text>
      <Text className="text-sm tabular-nums text-foreground">{props.value}</Text>
    </View>
  );
}

function MachineLoad({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const messages = useMessages();
  const { environments } = useEnvironments();
  const result = useAtomValue(serverEnvironment.liveHostResources({ environmentId, input: {} }));
  const connected =
    useEnvironmentPresentation(environmentId).presentation?.connection.phase === "connected";
  const sample = result._tag === "Success" ? result.value : null;
  const [staleSample, setStaleSample] = useState<typeof sample>(null);
  if (!connected && sample !== null && sample !== staleSample) setStaleSample(sample);
  if (!connected || sample === null || sample === staleSample) return null;
  const environment = environments.find((candidate) => candidate.environmentId === environmentId);
  const usedMemory = sample.totalMemoryBytes - sample.availableMemoryBytes;
  return (
    <View className="gap-2 border-b border-border py-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text accessibilityRole="header" className="text-sm font-t3-semibold text-foreground">
          {gt("Machine load")}
        </Text>
        {environment ? (
          <Text numberOfLines={1} className="shrink text-xs text-foreground-muted">
            {environment.label}
          </Text>
        ) : null}
      </View>
      <LoadRow
        label={gt("CPU", { $context: "machine load row label" })}
        value={
          sample.cpuUtilization === null ? gt("Unavailable") : `${percent(sample.cpuUtilization)}%`
        }
      />
      <LoadRow
        label={gt("Memory")}
        value={`${formatAttachmentSize(usedMemory, messages)} / ${formatAttachmentSize(sample.totalMemoryBytes, messages)}`}
      />
      {sample.diskFreeBytes != null && sample.diskTotalBytes != null ? (
        <LoadRow
          label={gt("Disk")}
          value={gt("{free} free", { free: formatAttachmentSize(sample.diskFreeBytes, messages) })}
        />
      ) : null}
    </View>
  );
}

export function ThreadStatusSections(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const structure = useQuietThreadStructure({
    environmentId: props.environmentId,
    threadId: props.threadId,
  });
  const plan = findLatestTaskList(structure?.projection ?? null);
  return (
    <View>
      {plan ? <TaskList plan={plan} /> : null}
      <MachineLoad environmentId={props.environmentId} />
    </View>
  );
}
