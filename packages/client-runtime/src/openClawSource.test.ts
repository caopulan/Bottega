import {
  EnvironmentId,
  ProviderInstanceId,
  type OrchestrationV2ThreadLinkMetadata,
  type ScopedThreadRef,
  type ThreadId,
} from "@renaissancemind/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it } from "vite-plus/test";
import { createBotSourceAtom } from "./openClawSource.ts";
import { threadKey } from "./state/entities.ts";
import { presentThreadShell } from "./state/models.ts";
import { v2Project, v2ThreadShell } from "./state/orchestrationV2TestFixtures.ts";

it("resolves source identity by environment and supports archived and legacy session links", () => {
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const hub = EnvironmentId.make("hub");
  const threadId = v2ThreadShell.id;
  const localRef = { environmentId: local, threadId };
  const remoteRef = { environmentId: remote, threadId };
  const shell = presentThreadShell(local, { ...v2ThreadShell, title: "Local session" });
  const project = { ...v2Project, title: "Remote project", environmentId: remote };
  const metadata = {
    title: "Archived remote session",
    projectId: v2Project.id,
    providerInstanceId: ProviderInstanceId.make("claudeAgent"),
  };
  const refs = Atom.make<readonly ScopedThreadRef[]>([localRef, remoteRef]);
  const shells = Atom.make(new Map([[threadKey(localRef), shell]]));
  const empty = Atom.make(null);
  const sourceAtom = createBotSourceAtom({
    threadShellAtom: (ref) => Atom.make((get) => get(shells).get(threadKey(ref)) ?? null),
    threadRefsAtom: refs,
    projectAtom: (ref) => Atom.make(ref.environmentId === remote ? project : null),
    threadLinkMetadata: ({ environmentId, input }) =>
      Atom.make(
        AsyncResult.success<Record<ThreadId, OrchestrationV2ThreadLinkMetadata>>(
          environmentId === remote && input.threadIds.includes(threadId)
            ? { [threadId]: metadata }
            : {},
        ),
      ),
    providersAtom: () => empty,
  });
  const registry = AtomRegistry.make();
  try {
    const fromRemote = { ...remoteRef, title: "Old title" };
    const source = registry.get(sourceAtom(fromRemote, local));
    expect(source).toMatchObject({
      ref: remoteRef,
      title: metadata.title,
      project,
      provider: { driverKind: "claudeAgent" },
    });
    const legacy = { environmentId: null, threadId, title: "Old title" };
    expect(registry.get(sourceAtom(legacy, local))).toMatchObject({
      ref: localRef,
      title: "Local session",
      provider: { driverKind: "codex" },
    });
    expect(registry.get(sourceAtom(legacy, hub)).ref).toBeNull();
    registry.set(refs, [remoteRef]);
    expect(registry.get(sourceAtom(legacy, hub)).ref).toEqual(remoteRef);
  } finally {
    registry.dispose();
  }
});
