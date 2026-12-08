import { useState } from "react";
import { Pressable, View } from "react-native";
import { T, useGT, useMessages } from "gt-react-native";
import type {
  ContextEntry,
  ContextKind,
  ContextTurn,
  RunId,
  ScopedThreadRef,
} from "@renaissancemind/contracts";
import {
  submittedContextPrompt,
  contextKindLabels,
  contextModeLabels,
  contextSourceLabels,
  type ContextBrowserMode,
} from "@renaissancemind/client-runtime/state/context-details";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";

function Choice(props: {
  label: string;
  options: ReadonlyArray<{ id: string; title: string }>;
  select: (id: string) => void;
}) {
  return (
    <Menu
      title={props.label}
      actions={[...props.options]}
      onPressAction={({ nativeEvent }) => props.select(nativeEvent.event)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.label}
        className="min-h-10 flex-row items-center rounded-lg bg-grouped-card px-3"
      >
        <Text className="flex-1 text-sm font-t3-medium text-foreground">{props.label}</Text>
        <Text className="text-foreground-secondary">⌄</Text>
      </Pressable>
    </Menu>
  );
}
interface Target {
  threadRef: ScopedThreadRef;
  revision: string;
}
export function ThreadContextHistory({
  threadRef,
  revision,
  progress,
}: Target & { progress: string }) {
  const gt = useGT(),
    [pages, setPages] = useState<number[]>([]),
    [pick, setPick] = useState<RunId | null>(null);
  const before = pages.at(-1);
  const query = useEnvironmentQuery(
    orchestrationEnvironment.contextExplorer({
      environmentId: threadRef.environmentId,
      input: {
        view: "turns",
        threadId: threadRef.threadId,
        revision,
        ...(before === undefined ? {} : { before }),
      },
    }),
  );
  const data = query.data?.view === "turns" ? query.data : null;
  const selected = data?.turns.find((t) => t.id === pick) ?? data?.turns[0];
  const title = (t: ContextTurn) =>
    gt("Turn {number} · {agent} · {model}", {
      number: t.ordinal,
      agent: t.instanceId,
      model: t.model,
    });
  if (query.error) return <Text>{query.error}</Text>;
  if (!data)
    return (
      <Text>
        <T>Loading…</T>
      </Text>
    );
  if (!selected)
    return (
      <Text>
        <T>No saved content to measure yet.</T>
      </Text>
    );
  return (
    <View className="gap-3">
      <Choice
        label={title(selected)}
        options={data.turns.map((t) => ({ id: t.id, title: title(t) }))}
        select={(id) => setPick(data.turns.find((t) => t.id === id)?.id ?? null)}
      />
      {(pages.length > 0 || data.earlier !== null) && (
        <View className="flex-row gap-2">
          <Button
            size="compact"
            label={gt("Earlier turns")}
            disabled={data.earlier === null}
            onPress={() => {
              const t = data.turns.at(-1);
              if (t) {
                setPick(null);
                setPages([...pages, t.ordinal]);
              }
            }}
          />
          <Button
            size="compact"
            label={gt("Newer turns")}
            disabled={!pages.length}
            onPress={() => {
              setPick(null);
              setPages(pages.slice(0, -1));
            }}
          />
        </View>
      )}
      <NativeTurn
        key={selected.id}
        threadRef={threadRef}
        revision={
          before === undefined && selected.id === data.turns[0]?.id ? progress : selected.id
        }
        runId={selected.id}
      />
    </View>
  );
}
function NativeTurn({ threadRef, revision, runId }: Target & { runId: RunId }) {
  const gt = useGT(),
    m = useMessages(),
    [step, setStep] = useState<number | undefined>(undefined),
    [kind, setKind] = useState<ContextKind | undefined>(undefined),
    [mode, setMode] = useState<ContextBrowserMode>("activity"),
    [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    orchestrationEnvironment.contextExplorer({
      environmentId: threadRef.environmentId,
      input: {
        view: "events",
        threadId: threadRef.threadId,
        runId,
        revision,
        offset,
        mode,
        ...(step ? { step } : {}),
        ...(kind ? { kind } : {}),
      },
    }),
  );
  const data = query.data?.view === "events" ? query.data : null;
  if (query.error) return <Text>{query.error}</Text>;
  if (!data)
    return (
      <Text>
        <T>Loading…</T>
      </Text>
    );
  return (
    <View className="gap-2">
      {data.reports.length > 0 && (
        <Choice
          label={step ? gt("Request {n}", { n: step }) : gt("Whole turn")}
          options={[
            { id: "all", title: gt("Whole turn") },
            ...data.reports.map((r) => ({
              id: String(r.step),
              title: gt("Request {n}, {count} tokens", { n: r.step, count: r.usedTokens }),
            })),
          ]}
          select={(v) => {
            setStep(v === "all" ? undefined : Number(v));
            setKind(undefined);
            setOffset(0);
          }}
        />
      )}
      <Choice
        label={m(contextModeLabels[mode])}
        options={Object.entries(contextModeLabels).map(([id, label]) => ({ id, title: m(label) }))}
        select={(v) => {
          if (v === "input" || v === "response" || v === "activity") {
            setMode(v);
            setOffset(0);
            setKind(undefined);
            if (v === "input" && !step) setStep(data.reports.at(-1)?.step);
          }
        }}
      />
      <Choice
        label={kind ? m(contextKindLabels[kind]) : gt("Content composition")}
        options={[
          { id: "all", title: gt("Content composition") },
          ...data.composition.map((g) => ({
            id: g.kind,
            title:
              m(contextKindLabels[g.kind]) +
              (g.estimatedTokens === null ? "" : "  ≈" + g.estimatedTokens),
          })),
        ]}
        select={(v) => {
          setKind(data.composition.find((g) => g.kind === v)?.kind);
          setOffset(0);
        }}
      />
      {data.hasSubmittedPrompt && (
        <NativeEntry
          row={{ ...submittedContextPrompt, title: gt("Submitted user request") }}
          threadRef={threadRef}
          runId={runId}
          revision={revision}
        />
      )}
      {data.partial && (
        <Text className="text-xs text-foreground-secondary">
          <T>Part of the native history is unavailable.</T>
        </Text>
      )}
      {data.basis === "saved" && (
        <Text className="text-xs text-foreground-secondary">
          <T>Showing recorded turn activity. The provider’s full request is unavailable.</T>
        </Text>
      )}
      {data.entries.map((row) => (
        <NativeEntry
          key={row.key}
          row={row}
          runId={runId}
          threadRef={threadRef}
          revision={revision}
        />
      ))}
      {!data.entries.length && (
        <Text>
          <T>No matching entries.</T>
        </Text>
      )}
      {(data.nextOffset !== null || offset > 0) && (
        <View className="flex-row gap-2">
          <Button
            label={gt("Previous")}
            size="compact"
            disabled={offset === 0}
            onPress={() => setOffset(Math.max(0, offset - 50))}
          />
          <Button
            label={gt("Next")}
            size="compact"
            disabled={data.nextOffset === null}
            onPress={() => setOffset(data.nextOffset ?? offset)}
          />
        </View>
      )}
    </View>
  );
}
function NativeEntry({
  row,
  runId,
  threadRef,
  revision,
}: Target & { row: ContextEntry; runId: RunId }) {
  const m = useMessages(),
    gt = useGT(),
    [open, setOpen] = useState(false),
    [offset, setOffset] = useState(0);
  const query = useEnvironmentQuery(
    open && row.expandable
      ? orchestrationEnvironment.contextExplorer({
          environmentId: threadRef.environmentId,
          input: {
            view: "body",
            threadId: threadRef.threadId,
            runId,
            key: row.key,
            offset,
            revision,
          },
        })
      : null,
  );
  const body = query.data?.view === "body" ? query.data : null;
  return (
    <View className="gap-1 border-b border-border py-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: !row.expandable }}
        disabled={!row.expandable}
        onPress={() => {
          setOpen(!open);
          setOffset(0);
        }}
      >
        <Text className="font-t3-medium text-sm text-foreground">
          {m(contextKindLabels[row.kind])} {row.title}
        </Text>
        <Text className="text-xs text-foreground-secondary">
          {m(contextSourceLabels[row.source])}
        </Text>
        {!open && !!row.preview && (
          <Text numberOfLines={1} className="text-xs text-foreground-secondary">
            {row.preview}
          </Text>
        )}
      </Pressable>
      {open &&
        (query.error ? (
          <Text>{query.error}</Text>
        ) : body ? (
          <>
            <Text selectable className="font-mono text-xs text-foreground">
              {body.text}
            </Text>
            {(offset > 0 || body.nextOffset !== null) && (
              <View className="flex-row gap-2">
                <Button
                  label={gt("Start")}
                  size="compact"
                  disabled={!offset}
                  onPress={() => setOffset(0)}
                />
                <Button
                  label={gt("Continue reading")}
                  size="compact"
                  disabled={body.nextOffset === null}
                  onPress={() => setOffset(body.nextOffset ?? offset)}
                />
              </View>
            )}
          </>
        ) : (
          <Text>
            <T>Loading…</T>
          </Text>
        ))}
    </View>
  );
}
