import { expect, it } from "@effect/vitest";
import { makeConversations } from "./conversations.ts";
import type { GatewayRequest } from "./wire.ts";

it("acknowledges an unread failed run even when the session has no unread message flag", async () => {
  const sessionInfo = {
    hasActiveRun: false,
    activeRunIds: [],
    agentId: "main",
    unread: false,
    status: "failed",
    lastReadAt: null as number | null,
    updatedAt: 10,
    endedAt: 20,
    suppressErrorNotice: false,
  };
  const request: GatewayRequest = async () => ({
    sessionKey: "agent:main:main",
    sessionId: "session",
    messages: [],
    nextOffset: 0,
    hasMore: false,
    sessionInfo,
  });
  const conversations = makeConversations(request, () => []);
  const input = { bindingId: "binding", agentId: "main", sessionKey: "agent:main:main" };

  await expect(conversations.chat(input, false)).resolves.toMatchObject({
    readMarker: { markedUnreadAt: null, activityAt: 20 },
  });

  sessionInfo.lastReadAt = 20;
  await expect(conversations.chat(input, false)).resolves.not.toHaveProperty("readMarker");
});
