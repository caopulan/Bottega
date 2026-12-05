import { useAtomValue } from "@effect/atom-react";
import {
  type OpenClawToolSection,
  openClawMainSessionKey,
  openClawProjectName,
  openClawSessionRows,
} from "@t3tools/client-runtime/openClawChat";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawDirectoryAgent,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { OpenClawToolLinks } from "./OpenClawToolLinks";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import {
  Loading,
  Notice,
  Pages,
  type AgentRef,
  useOpenClawCommand,
  useOpenClawNavigation,
} from "./controls";

export function OpenClawSessionList({
  env,
  target,
  mainKey,
  scopes,
  selected,
  compact = false,
  drawer = false,
  onOpen,
}: {
  env: EnvironmentId;
  target: AgentRef;
  mainKey: string;
  scopes: readonly string[];
  selected?: string | undefined;
  onOpen?: (key: string, title: string) => void;
  compact?: boolean;
  drawer?: boolean;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const [offset, setOffset] = useState(0);
  const [requestId, setRequestId] = useState(uuidv4);
  const openSession =
    onOpen ??
    ((sessionKey: string, title: string) => go({ ...target, view: "chat", sessionKey, title }));
  const size = 12;
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: env,
      input: { ...target, offset, limit: size },
    }),
  );
  const command = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const canCreate =
    useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env)) &&
    openClawAllows(scopes, "chat");
  const tint = drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted";
  return (
    <View className="gap-0.5">
      {openClawSessionRows(mainKey, q.data?.sessions ?? []).map((session) => {
        const title = session.title || gt("New conversation");
        const icon = session.key === mainKey ? "house" : "text.bubble";
        const open = () => openSession(session.key, title);
        return compact ? (
          <RowPressable
            key={session.key}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ selected: session.key === selected }}
            className={cn(
              "min-h-[44px] android:min-h-[48px] flex-row items-center gap-2 rounded-lg px-2",
              session.key === selected && "bg-thread-selected",
            )}
            interactionClassName={drawer ? "bg-thread-hover" : "bg-row-hover"}
            onPress={open}
          >
            <SymbolView name={icon} size={14} tintColorClassName={tint} />
            <AppText
              className={cn("flex-1 text-sm", drawer && "text-drawer-foreground")}
              numberOfLines={1}
            >
              {title}
            </AppText>
            {session.active && (
              <AppText className="text-xs text-foreground-muted">{gt("Running")}</AppText>
            )}
          </RowPressable>
        ) : (
          <ListActionRow
            key={session.key}
            icon={icon}
            label={title}
            description={[
              session.active ? gt("Running") : null,
              session.updatedAt ? new Date(session.updatedAt).toLocaleString() : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={open}
          />
        );
      })}
      {!q.data && <Loading error={q.error} retry={q.refresh} />}
      <Pages offset={offset} size={size} hasMore={q.data?.hasMore ?? false} change={setOffset} />
      {canCreate && (
        <Button
          label={gt("New chat")}
          icon="plus"
          tone={compact ? "text" : "primary"}
          loading={command.busy}
          disabled={!command.online}
          onPress={() =>
            void command.run({ ...target, kind: "create", requestId }, (r) => {
              setRequestId(uuidv4());
              openSession(r.sessionKey, gt("New conversation"));
            })
          }
        />
      )}
      <Notice text={command.error} />
    </View>
  );
}

export function OpenClawProjectRow({
  env,
  bindingId,
  agent,
  scopes,
  active,
  currentSession,
  selectedTool,
  onSelectTool,
  compact,
  drawer,
  environmentLabel,
}: {
  env: EnvironmentId;
  bindingId: string;
  agent: OpenClawDirectoryAgent;
  scopes: readonly string[];
  active: boolean;
  currentSession: string | null | undefined;
  selectedTool: OpenClawToolSection | undefined;
  onSelectTool: (section: OpenClawToolSection) => void;
  compact: boolean;
  drawer: boolean;
  environmentLabel?: string | undefined;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const [fold, setFold] = useState<boolean>();
  const expanded = fold ?? active;
  const target = { bindingId, agentId: agent.id };
  const mainKey = openClawMainSessionKey(agent);
  const selected = active && currentSession !== null ? (currentSession ?? mainKey) : undefined;
  const name = openClawProjectName(agent);
  const detail =
    name === "OpenClaw"
      ? environmentLabel
      : environmentLabel
        ? gt("OpenClaw · {environment}", { environment: environmentLabel })
        : "OpenClaw";
  const tint = drawer ? "accent-drawer-foreground-muted" : "accent-foreground-muted";
  return (
    <View>
      <View className="flex-row items-center">
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={name}
          accessibilityState={{ selected: !expanded && selected === mainKey }}
          className={cn(
            "min-h-[44px] android:min-h-[48px] flex-1 flex-row items-center gap-2 rounded-lg px-2",
            !expanded && selected === mainKey && "bg-thread-selected",
          )}
          interactionClassName={drawer ? "bg-thread-hover" : "bg-row-hover"}
          onPress={() => go({ ...target, view: "chat", sessionKey: mainKey, title: "main" })}
        >
          <SymbolView name="robot" size={compact ? 15 : 18} tintColorClassName={tint} />
          <AppText
            className={cn(
              "shrink font-t3-medium",
              compact && "text-sm",
              drawer && "text-drawer-foreground",
            )}
            numberOfLines={1}
          >
            {name}
          </AppText>
          {detail && (
            <AppText
              numberOfLines={1}
              className={cn(
                "flex-1 text-xs",
                drawer ? "text-drawer-foreground-muted" : "text-foreground-muted",
              )}
            >
              {detail}
            </AppText>
          )}
        </RowPressable>
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={gt("Conversations") + " · " + name}
          accessibilityState={{ expanded }}
          className="size-[44px] android:size-[48px] items-center justify-center"
          onPress={() => setFold(!expanded)}
        >
          <SymbolView
            name={expanded ? "chevron.down" : "chevron.right"}
            size={14}
            tintColorClassName={tint}
          />
        </RowPressable>
      </View>
      {expanded && (
        <View className="ml-4 border-l border-border pl-2">
          <OpenClawToolLinks
            compact
            drawer={drawer}
            selected={selectedTool}
            onSelect={onSelectTool}
          />
          <View className="my-1 border-t border-border" />
          <OpenClawSessionList
            env={env}
            target={target}
            mainKey={mainKey}
            scopes={scopes}
            selected={selected}
            compact
            drawer={drawer}
          />
        </View>
      )}
    </View>
  );
}
