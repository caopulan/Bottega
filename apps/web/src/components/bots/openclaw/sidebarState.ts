import { Atom } from "effect/reactivity";

export const botSectionExpanded = Atom.make(true);
export const agentRowExpanded = Atom.family((_identity: string) => Atom.make<boolean | null>(null));
