import type { OpenClawAssignmentStatus } from "@renaissancemind/contracts";
import { msg } from "gt-i18n";

export const openClawWorkStatusText = {
  pending: msg("Queued"),
  running: msg("Running"),
  needs_you: msg("Needs you"),
  done: msg("Completed"),
  stopped: msg("Stopped"),
  failed: msg("Failed"),
  unavailable: msg("Unavailable"),
} satisfies Record<typeof OpenClawAssignmentStatus.Type, ReturnType<typeof msg>>;
