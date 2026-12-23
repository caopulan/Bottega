import { StackActions, useNavigation } from "@react-navigation/native";
import { scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import { resolveLinkedThreadOpen } from "@renaissancemind/client-runtime/linked-thread";
import type { EnvironmentId, ScopedThreadRef } from "@renaissancemind/contracts";
import { parseBotLinkHref, resolveBotLink } from "@renaissancemind/shared/botLinks";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";

import type { OpenClawWorkspaceParams } from "../../lib/openClawLocation";
import { appAtomRegistry } from "../../state/atom-registry";
import { resolveThreadLink } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useLinkedEnvironments } from "../../state/peerLinks";
import { botSidebarEnvironmentIdsAtom } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useOpenLinkedThread, useOpenLinkedThreadRead } from "./useOpenLinkedThread";

export function readConversationLink(href: string, environmentId: EnvironmentId) {
  const thread = parseThreadLinkHref(href);
  if (thread) {
    return (
      resolveThreadLink((atom) => appAtomRegistry.get(atom), thread, environmentId) ??
      scopeThreadRef(thread.environmentId ?? environmentId, thread.threadId)
    );
  }
  const bot = parseBotLinkHref(href);
  if (!bot || !href.includes("/bots?")) return bot;
  const ids = appAtomRegistry.get(botSidebarEnvironmentIdsAtom);
  return resolveBotLink(
    bot,
    appAtomRegistry.get(serverEnvironment.openClawBindings(JSON.stringify(ids))),
  );
}

/**
 * Opens a thread that a link or chip in `viaEnvironmentId` points at: in place when this app is
 * connected to its environment, else read-only through `viaEnvironmentId`'s link to it.
 */
export function useOpenThreadLink(viaEnvironmentId: EnvironmentId | null) {
  const navigation = useNavigation();
  const openThread = useOpenLinkedThread();
  const openLinkedRead = useOpenLinkedThreadRead();
  const linkedEnvironments = useLinkedEnvironments(viaEnvironmentId);
  const { presentationById } = useEnvironments();
  return (input: ScopedThreadRef | string, title: string | null = null) => {
    const thread =
      typeof input === "string"
        ? viaEnvironmentId && readConversationLink(input, viaEnvironmentId)
        : input;
    if (!thread) return false;
    if ("view" in thread) {
      navigation.dispatch(
        StackActions.push("OpenClawWorkspace", {
          ...thread,
          ...(viaEnvironmentId && { viaEnvironmentId }),
        } satisfies OpenClawWorkspaceParams),
      );
      return true;
    }
    const label = linkedEnvironments.get(thread.environmentId);
    const own = presentationById.get(thread.environmentId);
    if (
      viaEnvironmentId !== null &&
      label !== undefined &&
      resolveLinkedThreadOpen({
        environmentId: thread.environmentId,
        viaEnvironmentId,
        own: own && { connected: own.connection.phase === "connected" },
        linked: true,
      }) === "linked"
    ) {
      openLinkedRead(thread, { viaEnvironmentId, label }, title);
      return true;
    }
    openThread({
      environmentId: String(thread.environmentId),
      threadId: String(thread.threadId),
    });
    return true;
  };
}
