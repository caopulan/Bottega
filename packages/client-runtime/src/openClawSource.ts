import {
  EnvironmentId,
  ProviderDriverKind,
  ThreadId,
  type OpenClawMessageOrigin,
  type OrchestrationV2ThreadLinkMetadata,
  type ScopedProjectRef,
  type ScopedThreadRef,
  type ServerProvider,
} from "@renaissancemind/contracts";
import { guessThreadLinkRef, threadLinkCandidates } from "@renaissancemind/shared/threadLinks";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import type { EnvironmentProject, EnvironmentThreadShell } from "./state/models.ts";
import { resolveProviderInstanceDisplayName } from "./state/providerInstanceDisplay.ts";

type ScopedSourceThread = Extract<OpenClawMessageOrigin, { kind: "t3-session" }>["thread"];
export type BotSourceThread =
  | ScopedSourceThread
  | (Omit<ScopedSourceThread, "environmentId"> & { readonly environmentId: null });

const decodeKey = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.NullOr(EnvironmentId), ThreadId, Schema.NullOr(EnvironmentId)]),
);

export function createBotSourceAtom(input: {
  readonly threadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadShell | null>;
  readonly threadRefsAtom: Atom.Atom<readonly ScopedThreadRef[]>;
  readonly projectAtom: (ref: ScopedProjectRef) => Atom.Atom<EnvironmentProject | null>;
  readonly threadLinkMetadata: (target: {
    readonly environmentId: EnvironmentId;
    readonly input: { readonly threadIds: readonly ThreadId[] };
  }) => Atom.Atom<
    AsyncResult.AsyncResult<Record<ThreadId, OrchestrationV2ThreadLinkMetadata>, unknown>
  >;
  readonly providersAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<readonly ServerProvider[] | null>;
}) {
  const family = Atom.family((key: string) =>
    Atom.make((get) => {
      const [environmentId, threadId, viaEnvironmentId] = decodeKey(JSON.parse(key));
      const link = { environmentId, threadId };
      const via = environmentId ?? viaEnvironmentId;
      const candidates = via === null ? [] : threadLinkCandidates(link, via);
      let pending = false;
      const lookup = (ref: ScopedThreadRef) => {
        const shell = get(input.threadShellAtom(ref));
        if (shell) return { ref, shell, metadata: shell };
        const result = get(
          input.threadLinkMetadata({
            environmentId: ref.environmentId,
            input: { threadIds: [ref.threadId] },
          }),
        );
        pending ||= AsyncResult.isInitial(result) || result.waiting;
        const metadata = AsyncResult.getOrElse(result, () => null)?.[ref.threadId];
        return metadata ? { ref, shell: null, metadata } : null;
      };
      let resolved: ReturnType<typeof lookup> = null;
      for (const candidate of candidates) {
        resolved = lookup(candidate);
        if (resolved) break;
      }
      if (!resolved && environmentId === null && !pending) {
        const ref = guessThreadLinkRef(link, get(input.threadRefsAtom));
        if (ref) resolved = lookup(ref);
      }
      const ref = resolved?.ref ?? (environmentId !== null ? { environmentId, threadId } : null);
      const shell = resolved?.shell ?? null;
      const metadata = resolved?.metadata;
      const project =
        ref && metadata?.projectId
          ? get(
              input.projectAtom({
                environmentId: ref.environmentId,
                projectId: metadata.projectId,
              }),
            )
          : null;
      const instanceId =
        shell?.runtime?.providerInstanceId ??
        shell?.modelSelection.instanceId ??
        metadata?.providerInstanceId;
      const provider =
        ref && instanceId
          ? get(input.providersAtom(ref.environmentId))?.find(
              (entry) => entry.instanceId === instanceId,
            )
          : undefined;
      return {
        ref,
        shell,
        project,
        title: metadata?.title.trim() || null,
        provider: instanceId
          ? {
              driverKind: provider?.driver ?? ProviderDriverKind.make(instanceId),
              displayName: provider ? resolveProviderInstanceDisplayName(provider) : instanceId,
              accentColor: provider?.accentColor,
              iconUrl: provider?.iconUrl,
            }
          : null,
      };
    }).pipe(Atom.withLabel(`bot-source:${key}`)),
  );
  return (source: BotSourceThread, viaEnvironmentId: EnvironmentId | null) =>
    family(
      JSON.stringify([
        source.environmentId,
        source.threadId,
        source.environmentId === null ? viaEnvironmentId : null,
      ]),
    );
}
