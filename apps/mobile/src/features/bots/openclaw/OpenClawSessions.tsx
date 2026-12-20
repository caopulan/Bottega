import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  openClawHistoryLimit,
  openClawSessionRows,
  selectOpenClawSessionPage,
} from "@renaissancemind/client-runtime/openClawChat";
import { nextSidebarHistoryLimit } from "@renaissancemind/client-runtime/state/sidebar-presentation";
import type { SidebarBotAvatar } from "@renaissancemind/client-runtime/collaboration";
import {
  openClawAllows,
  type EnvironmentId,
  type OpenClawAgentAvatar,
  type OpenClawDirectoryAgent,
  type OpenClawOrganizeConversation,
} from "@renaissancemind/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";
import type { AppBarAction } from "../../../components/ui/AppBar.types";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Menu } from "../../../components/ui/Menu";
import { RowPressable } from "../../../components/ui/RowPressable";
import { cn } from "../../../lib/cn";
import { useNowMinuteMs } from "../../../lib/clock";
import { relativeTime } from "../../../lib/time";
import { uuidv4 } from "../../../lib/uuid";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import { ThreadSwipeable } from "../../home/thread-swipe-actions";
import { SessionHistoryActions } from "../../home/SessionHistoryActions";
import { selectedThreadRowColors } from "../../threads/thread-list-v2-row-appearance";
import { useThreadListV2RowAppearance } from "../../threads/useThreadListV2RowAppearance";
import { BotSessionAvatars } from "../BotSessionAvatars";
import {
  Loading,
  Notice,
  type AgentRef,
  useOpenClawCommand,
  useOpenClawNavigation,
} from "./controls";

type Action = typeof OpenClawOrganizeConversation.Type.action | "regenerateTitle" | "fork";
type SessionRow = ReturnType<typeof openClawSessionRows>[number];

export function useNewOpenClawConversation(
  env: EnvironmentId,
  target: AgentRef,
  scopes: readonly string[],
  open: (key: string, title: string) => void,
): AppBarAction | undefined {
  const gt = useGT();
  const [requestId, setRequestId] = useState(uuidv4);
  const create = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const allowed = useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env));
  if (!allowed || !openClawAllows(scopes, "chat")) return undefined;
  return {
    icon: "plus",
    accessibilityLabel: gt("New conversation"),
    disabled: !create.online || create.busy,
    loading: create.busy,
    onPress: () =>
      void create.run({ ...target, kind: "create", requestId }, (receipt) => {
        setRequestId(uuidv4());
        open(receipt.sessionKey, gt("Untitled thread"));
      }),
  };
}

function ConversationRow({
  row,
  title,
  isMain,
  avatars,
  selected,
  drawer,
  onOpen,
  onAction,
}: {
  row: SessionRow;
  title: string;
  isMain: boolean;
  avatars: readonly SidebarBotAvatar[];
  selected: boolean;
  drawer: boolean;
  onOpen: () => void;
  onAction?: ((action: Action) => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const { width } = useWindowDimensions();
  const { rowAppearance } = useThreadListV2RowAppearance(drawer, selected);
  const status = row.needsInput
    ? gt("Needs you")
    : row.active
      ? gt("Running")
      : row.unread
        ? gt("New message")
        : null;
  const pin = row.pinned
    ? gt("Unpin", { $context: "verb, thread action" })
    : gt("Pin", { $context: "verb, thread action" });
  const settle = row.settled
    ? gt("Un-settle", { $context: "verb, thread action" })
    : gt("Settle", { $context: "verb, thread action" });
  const togglePin = () => onAction?.(row.pinned ? "unpin" : "pin");
  const toggleSettled = () => onAction?.(row.settled ? "unsettle" : "settle");
  const tint = selected
    ? selectedThreadRowColors.mutedIconTintClassName
    : rowAppearance.mutedIconTintClassName;
  const content = (close?: () => void) => (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={[title, status].filter(Boolean).join(", ")}
      accessibilityState={{ selected }}
      accessibilityActions={
        onAction
          ? [
              { name: "pin", label: pin },
              { name: "settle", label: settle },
            ]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "pin") togglePin();
        if (event.nativeEvent.actionName === "settle") toggleSettled();
      }}
      onPress={() => {
        close?.();
        onOpen();
      }}
      className={cn(
        "min-h-[44px] android:min-h-[48px] min-w-0 flex-row items-center gap-2 rounded-lg px-2",
        rowAppearance.className,
        selected && "bg-thread-selected",
      )}
      interactionClassName={rowAppearance.interactionClassName}
      interactionOpacity={rowAppearance.interactionOpacity}
    >
      <BotSessionAvatars avatars={avatars} />
      <AppText
        numberOfLines={1}
        className={cn(
          "min-w-0 flex-1 text-sm font-t3-medium",
          selected
            ? selectedThreadRowColors.foregroundClassName
            : rowAppearance.foregroundClassName,
        )}
      >
        {title}
      </AppText>
      {row.pinned && <SymbolView name="pin" size={12} tintColorClassName={tint} />}
      {(status || row.updatedAt > 0) && (
        <AppText
          className={cn(
            "text-xs",
            row.needsInput
              ? "text-warning-foreground"
              : selected
                ? selectedThreadRowColors.mutedForegroundClassName
                : rowAppearance.mutedForegroundClassName,
          )}
        >
          {status ?? relativeTime(new Date(row.updatedAt).toJSON(), undefined, m)}
        </AppText>
      )}
    </RowPressable>
  );
  if (!onAction) return content();
  return (
    <ThreadSwipeable
      threadKey={row.key}
      threadTitle={title}
      resetKey={row.key + String(row.settled)}
      backgroundColor={rowAppearance.swipeBackgroundColor}
      fullSwipeWidth={width - 32}
      containerStyle={rowAppearance.swipeContainerStyle}
      enableTrackpadSwipe
      primaryAction={{
        label: settle,
        accessibilityLabel: settle,
        icon: row.settled ? "arrow.uturn.backward" : "checkmark",
        onPress: toggleSettled,
      }}
      secondaryAction={null}
      onDelete={() => undefined}
    >
      {(close) => (
        <Menu
          accessibilityLabel={title}
          shouldOpenOnLongPress
          actions={[
            { id: "pin", title: pin, image: row.pinned ? "pin.slash" : "pin" },
            {
              id: "settle",
              title: settle,
              image: row.settled ? "arrow.uturn.backward" : "checkmark",
            },
            {
              id: "fork",
              title: gt("Fork conversation"),
              image: "arrow.triangle.branch",
            },
            ...(!isMain
              ? [
                  {
                    id: "regenerateTitle",
                    title: gt("Regenerate title"),
                    image: "arrow.clockwise",
                  },
                ]
              : []),
          ]}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === "pin") togglePin();
            if (nativeEvent.event === "settle") toggleSettled();
            if (nativeEvent.event === "fork") onAction?.("fork");
            if (nativeEvent.event === "regenerateTitle") onAction?.("regenerateTitle");
          }}
        >
          {content(close)}
        </Menu>
      )}
    </ThreadSwipeable>
  );
}

export function OpenClawSessionList({
  env,
  target,
  botName,
  botAvatar,
  mainKey,
  mainStatus,
  pendingSessionKeys,
  includeMain = true,
  selected,
  drawer = false,
  onOpen,
}: {
  env: EnvironmentId;
  target: AgentRef;
  botName: string;
  botAvatar: OpenClawAgentAvatar | undefined;
  mainKey: string;
  mainStatus?: OpenClawDirectoryAgent["mainStatus"];
  pendingSessionKeys?: OpenClawDirectoryAgent["pendingSessionKeys"];
  includeMain?: boolean;
  selected?: string | undefined;
  drawer?: boolean;
  onOpen?: (key: string, title: string) => void;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const [showSettled, setShowSettled] = useState(false);
  const [historyLimit, setHistoryLimit] = useAtom(openClawHistoryLimit(env, target));
  const nowMs = useNowMinuteMs();
  const q = useEnvironmentQuery(
    serverEnvironment.openClawSessions({
      environmentId: env,
      input: { ...target, conversationMainKey: mainKey },
    }),
  );
  const organize = useOpenClawCommand(env, serverEnvironment.openClawOperate);
  const allowed = useAtomValue(serverEnvironment.openClawOperate.permissionAtom(env));
  if (!q.data) return <Loading error={q.error} retry={q.refresh} />;
  const rows = openClawSessionRows(mainKey, q.data.sessions, mainStatus, q.data.sidebar, {
    includeMain,
    pendingSessionKeys,
  });
  const page = selectOpenClawSessionPage({ rows, selected, historyLimit, nowMs });
  const { settled } = page;
  if (!includeMain && rows.length === 0 && !q.error && !organize.error) {
    return (
      <AppText
        className={cn(
          "px-2 py-1.5 text-xs",
          drawer ? "text-drawer-foreground-muted" : "text-foreground-muted",
        )}
      >
        {gt("No threads yet")}
      </AppText>
    );
  }
  const canOrganize = allowed && organize.online && q.data.sidebar !== undefined;
  const avatars = [
    { id: target.agentId, agentId: target.agentId, name: botName, avatar: botAvatar },
  ];
  const renderRow = (row: SessionRow) => {
    const main = row.key === mainKey;
    const title = main
      ? gt("Main", { $context: "main OpenClaw conversation" })
      : row.title || gt("Untitled thread");
    return (
      <ConversationRow
        key={row.key}
        row={row}
        title={title}
        isMain={main}
        avatars={avatars}
        selected={row.key === selected}
        drawer={drawer}
        onOpen={() =>
          onOpen
            ? onOpen(row.key, title)
            : go({ ...target, view: "chat", sessionKey: row.key, title })
        }
        onAction={
          canOrganize
            ? (action) => {
                if (action === "fork") {
                  const forkTitle = gt("{title} (fork)", { title }).slice(0, 200);
                  void organize.run(
                    {
                      ...target,
                      kind: "fork",
                      sessionKey: row.key,
                      requestId: uuidv4(),
                      title: forkTitle,
                    },
                    (receipt) =>
                      onOpen
                        ? onOpen(receipt.sessionKey, forkTitle)
                        : go({
                            ...target,
                            view: "chat",
                            sessionKey: receipt.sessionKey,
                            title: forkTitle,
                          }),
                  );
                  return;
                }
                if (action === "regenerateTitle") {
                  void organize.run({ ...target, kind: "regenerateTitle", sessionKey: row.key });
                  return;
                }
                void organize.run(
                  { ...target, kind: "organize", sessionKey: row.key, action },
                  action === "settle" ? () => setShowSettled(false) : undefined,
                );
              }
            : undefined
        }
      />
    );
  };
  return (
    <View>
      {page.threads.map(renderRow)}
      <SessionHistoryActions
        sidebar={drawer}
        onShowMore={
          page.hiddenHistoryCount > 0 ? () => setHistoryLimit(nextSidebarHistoryLimit) : undefined
        }
        onCollapse={page.visibleHistoryCount > 0 ? () => setHistoryLimit(0) : undefined}
      />
      {settled.length > 0 && (
        <>
          <RowPressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showSettled }}
            onPress={() => setShowSettled(!showSettled)}
            className="min-h-[44px] flex-row items-center gap-1.5 rounded-lg px-2"
          >
            <SymbolView
              name={showSettled ? "chevron.down" : "chevron.right"}
              size={12}
              tintColorClassName="accent-foreground-muted"
            />
            <AppText className="text-xs text-foreground-muted">
              {gt("Settled", { $context: "thread state" })}
            </AppText>
          </RowPressable>
          {showSettled && settled.map(renderRow)}
        </>
      )}
      <Notice text={q.error || organize.error} />
    </View>
  );
}
