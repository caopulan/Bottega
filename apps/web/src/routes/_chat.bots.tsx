import { createFileRoute } from "@tanstack/react-router";
import { BotsPage } from "../components/bots/BotsPage";

export const Route = createFileRoute("/_chat/bots")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): {
    env?: string;
    bot?: string;
    item?: string;
    view?:
      | "create"
      | "settings"
      | "memory"
      | "automation"
      | "files"
      | "items"
      | "connectors"
      | "chat";
  } => ({
    ...(typeof raw.env === "string" ? { env: raw.env } : {}),
    ...(typeof raw.bot === "string" ? { bot: raw.bot } : {}),
    ...(typeof raw.item === "string" ? { item: raw.item } : {}),
    ...(raw.view === "create" ||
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
