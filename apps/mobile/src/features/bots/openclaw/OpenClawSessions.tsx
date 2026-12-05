import { useAtomValue } from "@effect/atom-react";
import { openClawSessionRows } from "@t3tools/client-runtime/openClawChat";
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
  mainStatus,
  scopes,
  selected,
  compact = false,
  drawer = false,
  onOpen,
}: {
  env: EnvironmentId;
  target: AgentRef;
  mainKey: string;
  mainStatus?: OpenClawDirectoryAgent["mainStatus"];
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
      {openClawSessionRows(mainKey, q.data?.sessions ?? [], mainStatus).map((session) => {
        const title = session.title || gt("New conversation");
        const status = session.active ? gt("Running") : session.unread ? gt("New message") : null;
        const icon = session.key === mainKey ? "house" : "text.bubble";
        const open = () => openSession(session.key, title);
        return compact ? (
          <RowPressable
            key={session.key}
            accessibilityRole="button"
            accessibilityLabel={[title, status].filter(Boolean).join(", ")}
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
            {status && (
              <AppText className="text-xs font-t3-medium text-foreground-muted">{status}</AppText>
            )}
          </RowPressable>
        ) : (
          <ListActionRow
            key={session.key}
            icon={icon}
            label={title}
            description={[
              status,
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
