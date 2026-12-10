import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  matchesShareSearchQuery,
  mergeShareDraftText,
  resolveActiveWorkspaceShareTarget,
} from "./share-destination-model";

describe("share-destination-model", () => {
  it("extracts an OpenClaw bot chat underneath an overlay sheet", () => {
    expect(
      resolveActiveWorkspaceShareTarget([
        { name: "Home" },
        {
          name: "OpenClawWorkspace",
          params: {
            environmentId: "env-1",
            view: "chat",
            bindingId: "gw-1",
            agentId: "assistant",
            sessionKey: "agent:assistant:main",
            title: "Assistant",
          },
        },
        { name: "ShareDestination", params: { incomingShareId: "share-1" } },
      ]),
    ).toEqual({
      kind: "openclaw",
      environmentId: EnvironmentId.make("env-1"),
      bindingId: "gw-1",
      agentId: "assistant",
      sessionKey: "agent:assistant:main",
      title: "Assistant",
    });
  });

  it("extracts a collaboration room or existing thread, and ignores draft threads", () => {
    expect(
      resolveActiveWorkspaceShareTarget([
        { name: "Home" },
        {
          name: "OpenClawWorkspace",
          params: { environmentId: "env-1", view: "room", roomId: "room-7", title: "Review" },
        },
      ]),
    ).toEqual({
      kind: "room",
      environmentId: EnvironmentId.make("env-1"),
      roomId: "room-7",
      title: "Review",
    });

    expect(
      resolveActiveWorkspaceShareTarget([
        { name: "Home" },
        { name: "Thread", params: { environmentId: "env-1", threadId: "thread-9" } },
      ]),
    ).toEqual({
      kind: "thread",
      environmentId: EnvironmentId.make("env-1"),
      threadId: ThreadId.make("thread-9"),
    });

    expect(
      resolveActiveWorkspaceShareTarget([
        { name: "Home" },
        { name: "Thread", params: { draft: { environmentId: "env-1", projectId: "proj-1" } } },
      ]),
    ).toBeNull();
  });

  it("matches multi-token search queries across target fields", () => {
    expect(matchesShareSearchQuery("mac research", ["Researcher", "Mac Studio"])).toBe(true);
    expect(matchesShareSearchQuery("mac finance", ["Researcher", "Mac Studio"])).toBe(false);
    expect(matchesShareSearchQuery("   ", ["Anything"])).toBe(true);
  });

  it("merges shared text without overwriting existing draft content", () => {
    expect(mergeShareDraftText("", "https://example.com")).toBe("https://example.com");
    expect(mergeShareDraftText("Look at this:", "https://example.com")).toBe(
      "Look at this:\n\nhttps://example.com",
    );
    expect(mergeShareDraftText("Existing", "   ")).toBe("Existing");
  });
});
