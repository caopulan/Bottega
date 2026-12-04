import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { PlusIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { BotSidebarChat } from "./orca/BotSidebarChat";

export function BotNewChat({ env, botId }: { env: EnvironmentId; botId: string }) {
  const gt = useGT(),
    nav = useNavigate(),
    create = useAtomCommand(serverEnvironment.botChatCreate);
  const can = useAtomValue(serverEnvironment.botChatCreate.permissionAtom(env));
  const [pending, setPending] = useState(false),
    [retry, setRetry] = useState(""),
    [err, setErr] = useState("");
  if (!can) return null;
  const open = async () => {
    if (pending) return;
    setPending(true);
    setErr("");
    const requestId = retry || randomUUID();
    setRetry(requestId);
    const result = await create({ environmentId: env, input: { botId, requestId } });
    setPending(false);
    if (result._tag === "Failure") {
      setErr(String(squashAtomCommandFailure(result)));
      return;
    }
    setRetry("");
    await nav({ to: "/bots", search: { env, bot: botId, session: result.value } });
  };
  return (
    <>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={gt("New bot chat")}
        title={gt("New bot chat")}
        disabled={pending}
        onClick={() => void open()}
      >
        <PlusIcon />
      </Button>
      {err && (
        <span role="status" className="text-xs text-destructive">
          {err}
        </span>
      )}
    </>
  );
}

export function BotChatRows({
  env,
  botId,
  selected,
  active,
}: {
  env: EnvironmentId;
  botId: string;
  selected?: ThreadId | undefined;
  active: boolean;
}) {
  const gt = useGT(),
    [offset, setOffset] = useState(0);
  const q = useEnvironmentQuery(
    serverEnvironment.botChats({ environmentId: env, input: { botId, offset, limit: 12 } }),
  );
  return (
    <div className="ml-5 grid gap-0.5 border-l border-sidebar-border pl-1.5">
      {q.data?.chats.map((chat) => (
        <BotSidebarChat
          key={chat.threadId}
          env={env}
          botId={botId}
          chat={chat}
          active={active && (selected ? selected === chat.threadId : chat.kind === "home")}
        />
      ))}
      {q.error && (
        <span role="status" className="text-xs text-destructive">
          {q.error}
        </span>
      )}
      {(offset > 0 || q.data?.hasMore) && (
        <div className="flex items-center gap-1">
          {offset > 0 && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Newer chats")}
              onClick={() => setOffset(Math.max(0, offset - 12))}
            >
              <ChevronLeftIcon />
            </Button>
          )}
          {q.data?.hasMore && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt("Older chats")}
              onClick={() => setOffset(offset + 12)}
            >
              <ChevronRightIcon />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
