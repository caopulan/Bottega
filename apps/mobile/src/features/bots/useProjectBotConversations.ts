import { useAtomValue } from "@effect/atom-react";
import { useNavigationState } from "@react-navigation/native";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { serverEnvironment } from "../../state/server";
import { OpenClawConversationLocation } from "../../lib/openClawLocation";

import {
  projectBotSessionKey,
  projectBotRoomKey,
  projectBotConversationsFromDirectories,
  type ProjectBotConversationData,
} from "@renaissancemind/client-runtime/collaboration";

const directories = Atom.family((key: string) => {
  const ids = JSON.parse(key) as EnvironmentId[];
  const sources = ids.map((environmentId) => ({
    environmentId,
    claw: serverEnvironment.openClawDirectory({ environmentId, input: {} }),
    collaboration: serverEnvironment.collaborationDirectory({ environmentId, input: {} }),
  }));
  return Atom.make((get): ProjectBotConversationData =>
    projectBotConversationsFromDirectories(
      sources.map((source) => ({
        environmentId: source.environmentId,
        claw: Option.getOrUndefined(AsyncResult.value(get(source.claw))),
        collaboration: Option.getOrUndefined(AsyncResult.value(get(source.collaboration))),
      })),
    ),
  );
});

export function useProjectBotConversations(ids: readonly EnvironmentId[]) {
  return useAtomValue(directories(JSON.stringify(ids)));
}

const isOpenClawConversation = Schema.is(OpenClawConversationLocation);

export function useSelectedProjectBotKey(data: ProjectBotConversationData): string | null {
  return useNavigationState((state) => {
    const route = state.routes[state.index];
    if (route?.name !== "OpenClawWorkspace" || !isOpenClawConversation(route.params)) return null;
    const params = route.params;
    if (params.view === "room") {
      const room = data.rooms.find(
        (room) => room.environmentId === params.environmentId && room.id === params.roomId,
      );
      return room ? projectBotRoomKey(room) : null;
    }
    if (params.view !== "chat") return null;
    const selected = data.sessions.find(
      (session) =>
        session.environmentId === params.environmentId &&
        session.bindingId === params.bindingId &&
        session.agentId === params.agentId &&
        session.sessionKey === params.sessionKey,
    );
    return selected ? projectBotSessionKey(selected) : null;
  });
}
