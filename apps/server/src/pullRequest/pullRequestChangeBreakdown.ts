import type { PullRequestChangeBreakdown } from "@renaissancemind/contracts";
import { summarizeChangedFiles } from "@renaissancemind/shared/changedFileKind";
import type { ProviderFileStats } from "@renaissancemind/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
