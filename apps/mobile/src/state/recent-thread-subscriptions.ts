import { threadRefsEqual } from "@renaissancemind/client-runtime/state/entities";
import {
  AuthOrchestrationReadScope,
  isBotExecutionThread,
  type ScopedThreadRef,
} from "@renaissancemind/contracts";
import { Atom } from "effect/reactivity";

import { connectedEnvironmentIdsAtom } from "./presentation";
import { recentThreadsToSync } from "./recent-thread-sync";
import { environmentSession, sessionHasScope } from "./session";
import { environmentThreadShells } from "./threads";

export const recentThreadRefsAtom = Atom.make((get) => {
  const eligible = new Set(
    get(connectedEnvironmentIdsAtom).filter(
      (id) =>
        get(environmentSession.initialConfigValueAtom(id))?.threadSnapshotPagination === true &&
        sessionHasScope(get(environmentSession.sessionStateAtom(id)), AuthOrchestrationReadScope),
    ),
  );
  const rows = get(environmentThreadShells.navigationThreadShellsAtom);
  const next = recentThreadsToSync(
    rows.filter(
      (row) =>
        !isBotExecutionThread(row.id) &&
        row.deletedAt === null &&
        (row.visibleItemCount > 0 || row.latestRun !== null || row.latestUserMessageAt !== null),
    ),
    eligible,
  );
  const previous = get.self<ReadonlyArray<ScopedThreadRef>>();
  return previous._tag === "Some" && threadRefsEqual(previous.value, next) ? previous.value : next;
});
