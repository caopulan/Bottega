import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import type { CollaborationRoom, EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { serverEnvironment } from "../../state/server";
import { OpenClawConversationLocation } from "../../lib/openClawLocation";

import {
  projectBotSessionKey,
  projectBotSessionsFromDirectory,
  type ProjectBotConversationData,
  type ScopedOpenClawProjectSession,
} from "@t3tools/client-runtime/collaboration";

const directories = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    claw: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
    collaboration: serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get): ProjectBotConversationData => {
    const sessions: ScopedOpenClawProjectSession[] = [];
    const rooms: Array<CollaborationRoom & { environmentId: EnvironmentId }> = [];
    for (const source of sources) {
      const claw = Option.getOrUndefined(AsyncResult.value(get(source.claw)));
      const collaboration = Option.getOrUndefined(AsyncResult.value(get(source.collaboration)));
      sessions.push(...projectBotSessionsFromDirectory(source.environmentId, claw));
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

const isOpenClawConversation = Schema.is(OpenClawConversationLocation);

export function useSelectedProjectBotKey(
  sessions: readonly ScopedOpenClawProjectSession[],
): string | null {
  return useNavigationState((state) => {
    const route = state.routes[state.index];
    if (
      route?.name !== "OpenClawWorkspace" ||
      !isOpenClawConversation(route.params) ||
      route.params.view !== "chat"
    )
      return null;
    const params = route.params;
    const selected = sessions.find(
      (session) =>
        session.environmentId === params.environmentId &&
        session.bindingId === params.bindingId &&
        session.agentId === params.agentId &&
        session.sessionKey === params.sessionKey,
    );
    return selected ? projectBotSessionKey(selected) : null;
  });
}
