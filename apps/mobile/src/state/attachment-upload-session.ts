import { ConnectionTransientError } from "@renaissancemind/client-runtime/connection";
import {
  attachmentUploadError,
  type AttachmentUploadError,
} from "@renaissancemind/client-runtime/state/attachment-uploads";
import { sessionDeniesScope } from "@renaissancemind/client-runtime/state/session";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { msg } from "gt-react-native";
import { m } from "../i18n/messages";
import { appAtomRegistry } from "./atom-registry";
import { environmentSession, sessionHasScope } from "./session";
import { shouldRetryThreadOutboxDelivery, threadOutboxRetryDelayMs } from "./thread-outbox-model";
import { workspaceConnections } from "./workspace";

const isConnectionTransientError = Schema.is(ConnectionTransientError);

// The connection summary, upload origin and grant can arrive separately on reconnect.
export const attachmentUploadSessionAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const transport = get(environmentSession.transportSessionAtom(environmentId));
    if (
      !AsyncResult.isSuccess(transport) ||
      Option.isNone(transport.value) ||
      Option.isNone(get(environmentSession.preparedConnectionValueAtom(environmentId)))
    ) {
      return null;
    }
    const socket = transport.value.value;
    const session = get(environmentSession.sessionStateAtom(environmentId));
    // Revalidation may carry the previous socket's grant. Only keep it on the same socket.
    if (session.waiting) return Option.getOrNull(get.self()) === socket ? socket : null;
    if (sessionHasScope(session, AuthOrchestrationOperateScope)) return socket;
    return sessionDeniesScope(session, AuthOrchestrationOperateScope) ? ("denied" as const) : null;
  }),
);

const retryTransport = {
  while: ({ cause }: AttachmentUploadError) =>
    isConnectionTransientError(cause)
      ? cause.httpStatus === undefined
      : shouldRetryThreadOutboxDelivery(cause),
  schedule: Schedule.forever.pipe(
    Schedule.modifyDelay(({ attempt }) => Effect.succeed(threadOutboxRetryDelayMs(attempt))),
  ),
};

/** A new socket can replace a stalled one without the environment ever appearing offline. */
export function uploadOnCurrentSession<A>(
  environmentId: EnvironmentId,
  upload: Effect.Effect<A, AttachmentUploadError>,
  stillAttached?: Atom.Atom<boolean>,
) {
  const session = Atom.make((get) => {
    if (stillAttached && !get(stillAttached)) return "removed" as const;
    const target = get(workspaceConnections.environmentsAtom).find(
      (item) => item.environmentId === environmentId,
    );
    if (!target && get(workspaceConnections.isReadyAtom)) return "removed" as const;
    return target?.connectionState === "connected"
      ? get(attachmentUploadSessionAtom(environmentId))
      : null;
  });
  return AtomRegistry.toStream(appAtomRegistry, session).pipe(
    Stream.switchMap((current) => {
      if (current === "removed") return Stream.succeed(null);
      if (current === null) return Stream.empty;
      if (current === "denied") {
        return Stream.fail(
          attachmentUploadError(new Error(m(msg("This connection cannot upload attachments.")))),
        );
      }
      // Native HTTP can lose the route before the socket notices. Back off within
      // that session, and interrupt both the transfer and its backoff on replacement.
      return Stream.fromEffect(Effect.retry(upload, retryTransport));
    }),
    Stream.runHead,
    Effect.map(Option.getOrNull),
  );
}
