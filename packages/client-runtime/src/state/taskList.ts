import type { OrchestrationV2PlanArtifact, RunId } from "@renaissancemind/contracts";
import type { ThreadStructure } from "./shell.ts";

export type TaskListPlan = Extract<OrchestrationV2PlanArtifact, { readonly kind: "todo_list" }>;

// Snapshots do not load plans in run order, so the run ordinal decides which list is newest.
export function findLatestTaskList(projection: ThreadStructure | null): TaskListPlan | null {
  if (projection === null) return null;
  const runOrdinals = new Map<RunId | null, number>(
    projection.runs.map((run) => [run.id, run.ordinal]),
  );
  let latest: TaskListPlan | null = null;
  for (const plan of projection.plans) {
    if (plan.kind !== "todo_list" || plan.status === "superseded") continue;
    if (
      latest === null ||
      (runOrdinals.get(plan.runId) ?? -1) >= (runOrdinals.get(latest.runId) ?? -1)
    ) {
      latest = plan;
    }
  }
  return latest === null || latest.steps.length === 0 ? null : latest;
}
