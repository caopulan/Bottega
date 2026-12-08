import { useAtomValue } from "@effect/atom-react";
import type { ContextTurn, ScopedThreadRef } from "@renaissancemind/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { formatEnvironmentQueryError } from "../../../state/query";

export function useContextTimeline(
  ref: ScopedThreadRef,
  revision: string,
  cursors: readonly number[],
) {
  const atoms = [undefined, ...cursors].map((before) =>
    orchestrationEnvironment.contextExplorer({
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        view: "turns",
        timeline: true,
        ...(before ? { before } : { revision }),
      },
    }),
  );
  const pages = Atom.make((get) => {
    let earlier: ContextTurn | null = null;
    const turns = new Map<ContextTurn["id"], ContextTurn>();
    let ready = false;
    for (const atom of atoms) {
      const state = get(atom);
      if (state._tag === "Failure")
        return { data: null, error: formatEnvironmentQueryError(state.cause) };
      const page = AsyncResult.getOrElse(state, () => null);
      if (page?.view !== "turns") continue;
      ready = true;
      for (const turn of page.turns) turns.set(turn.id, turn);
      earlier = page.earlier;
    }
    return { data: ready ? { turns: [...turns.values()], earlier } : null, error: null };
  });
  return useAtomValue(pages);
}
