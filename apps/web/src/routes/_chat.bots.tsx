import {
  isOpenClawToolsPanel,
  type OpenClawToolsPanel,
} from "@renaissancemind/client-runtime/openClawChat";
import { ProjectId, ThreadId } from "@renaissancemind/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { BotsPage } from "../components/bots/BotsPage";

export const Route = createFileRoute("/_chat/bots")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): {
    env?: string;
    bot?: string;
    room?: string;
    project?: ProjectId;
    claw?: string;
    agent?: string;
    conversation?: string;
    panel?: "chats" | OpenClawToolsPanel;
    item?: string;
    session?: ThreadId;
    view?:
      | "import"
      | "overview"
      | "create"
      | "new-room"
      | "new-agent"
      | "gateway"
      | "settings"
      | "memory"
      | "automation"
      | "files"
      | "items"
      | "connectors"
      | "chat";
  } => ({
    ...(typeof raw.room === "string" && raw.room.trim() && raw.room.length <= 256
      ? { room: raw.room.trim() }
      : {}),
    ...(typeof raw.project === "string" && raw.project.trim()
      ? { project: ProjectId.make(raw.project.trim()) }
      : {}),
    ...(typeof raw.claw === "string" && raw.claw.length <= 256 ? { claw: raw.claw } : {}),
    ...(typeof raw.agent === "string" && raw.agent.length <= 256 ? { agent: raw.agent } : {}),
    ...(typeof raw.conversation === "string" && raw.conversation.length <= 1024
      ? { conversation: raw.conversation }
      : {}),
    ...(raw.panel === "chats" || isOpenClawToolsPanel(raw.panel) ? { panel: raw.panel } : {}),
    ...(typeof raw.env === "string" ? { env: raw.env } : {}),
    ...(typeof raw.session === "string" && raw.session.trim()
      ? { session: ThreadId.make(raw.session) }
      : {}),
    ...(typeof raw.bot === "string" ? { bot: raw.bot } : {}),
    ...(typeof raw.item === "string" ? { item: raw.item } : {}),
    ...(raw.view === "import" ||
    raw.view === "overview" ||
    raw.view === "create" ||
    raw.view === "new-room" ||
    raw.view === "new-agent" ||
    raw.view === "gateway" ||
    raw.view === "settings" ||
    raw.view === "memory" ||
    raw.view === "files" ||
    raw.view === "items" ||
    raw.view === "connectors" ||
    raw.view === "chat" ||
    raw.view === "automation"
      ? { view: raw.view }
      : {}),
  }),
  component: BotsPage,
});
