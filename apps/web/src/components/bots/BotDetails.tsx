import type { BotProfile, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ActivityIcon,
  BookOpenIcon,
  CableIcon,
  ChevronRightIcon,
  ClockIcon,
  FolderIcon,
  ListChecksIcon,
} from "lucide-react";
import { useState } from "react";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { ActivityRowButton } from "./orca/ActivityRowButton";
import { BotPanelSection } from "./orca/BotPanelSection";

export type BotDetailView =
  | "overview"
  | "items"
  | "memory"
  | "files"
  | "connectors"
  | "automation"
  | "settings";
export function BotDetails({
  env,
  bot,
  files,
  connectors,
  onOpen,
  onWork,
}: {
  env: EnvironmentId;
  bot: BotProfile;
  files: boolean;
  connectors: boolean;
  onOpen: (view: BotDetailView) => void;
  onWork: (item: string, thread: ThreadId | null) => void;
}) {
  const gt = useGT(),
    [showWork, setShowWork] = useState(true),
    [showWorkspace, setShowWorkspace] = useState(true);
  const work = useEnvironmentQuery(
    serverEnvironment.botWorkList({ environmentId: env, input: { botId: bot.id, limit: 4 } }),
  );
  return (
    <>
      <BotPanelSection
        title={gt("Work items")}
        fold={{ open: showWork, onOpenChange: setShowWork }}
        summary={work.data?.total ? String(work.data.total) : undefined}
      >
        {work.data?.items.map((item) => (
          <ActivityRowButton
            key={item.id}
            icon={<ActivityIcon className="size-3.5" />}
            title={item.title}
            onClick={() => onWork(item.id, item.threadId)}
          />
        ))}
        <ActivityRowButton
          icon={<ListChecksIcon className="size-3.5" />}
          title={gt("Open work items")}
          meta={<ChevronRightIcon className="size-3" />}
          onClick={() => onOpen("items")}
        />
        {work.error && (
          <p role="status" className="px-2 text-xs text-destructive">
            {work.error}
          </p>
        )}
      </BotPanelSection>
      <BotPanelSection
        title={gt("Workspace")}
        fold={{ open: showWorkspace, onOpenChange: setShowWorkspace }}
      >
        <ActivityRowButton
          icon={<BookOpenIcon className="size-3.5" />}
          title={gt("Memory", { $context: "bot long-term memory" })}
          onClick={() => onOpen("memory")}
        />
        {files && (
          <ActivityRowButton
            icon={<FolderIcon className="size-3.5" />}
            title={gt("Files")}
            onClick={() => onOpen("files")}
          />
        )}
        <ActivityRowButton
          icon={<ClockIcon className="size-3.5" />}
          title={gt("Automations")}
          onClick={() => onOpen("automation")}
        />
        {connectors && (
          <ActivityRowButton
            icon={<CableIcon className="size-3.5" />}
            title={gt("Connectors")}
            meta={bot.connectorNeedsYou || undefined}
            onClick={() => onOpen("connectors")}
          />
        )}
      </BotPanelSection>
    </>
  );
}
