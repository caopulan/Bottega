import { useAtomValue } from "@effect/atom-react";
import type { CollaborationRoom, EnvironmentId, OpenClawProjectSession } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";

import { serverEnvironment } from "../../state/server";

import type { ProjectBotConversationData } from "@t3tools/client-runtime/collaboration";

const directories = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    claw: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
    collaboration: serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get): ProjectBotConversationData => {
    const sessions: Array<OpenClawProjectSession & { environmentId: EnvironmentId }> = [];
    const rooms: Array<CollaborationRoom & { environmentId: EnvironmentId }> = [];
    for (const source of sources) {
      const claw = Option.getOrUndefined(AsyncResult.value(get(source.claw)));
      const collaboration = Option.getOrUndefined(AsyncResult.value(get(source.collaboration)));
      sessions.push(
        ...(claw?.projectSessions ?? []).map((session) => ({
          ...session,
          environmentId: source.environmentId,
        })),
      );
      rooms.push(
        ...(collaboration?.rooms ?? []).map((room) => ({
          ...room,
          environmentId: source.environmentId,
        })),
      );
    }
    return { sessions, rooms };
  });
});

export function useProjectBotConversations(ids: readonly EnvironmentId[]) {
  return useAtomValue(directories(JSON.stringify(ids)));
}
