import type { ServerConfig } from "./server.ts";

/** Historical internal threads stay hidden when loading existing databases. */
export function isBotExecutionThread(id: string): boolean {
  return id.startsWith("bot-work:") || id.startsWith("bot-home:");
}

export function offersOpenClawBots(
  config: Pick<ServerConfig, "openClawBots" | "settings"> | null | undefined,
) {
  return config?.openClawBots === true && config.settings.botsEnabled;
}
