import * as NodeCrypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const storageState = vi.hoisted(() => ({
  files: new Map<string, string>(),
}));

const nativeMocks = vi.hoisted(() => ({
  donate: vi.fn().mockResolvedValue(true),
  remove: vi.fn().mockResolvedValue(true),
}));

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { BASE64: "base64" },
  digestStringAsync: async (_alg: string, input: string) =>
    NodeCrypto.createHash("sha256").update(input).digest("base64"),
}));

vi.mock("expo-file-system", () => ({
  Paths: { document: "/documents" },
  File: class MockFile {
    readonly path: string;
    constructor(parent: string, name: string) {
      this.path = `${parent}/${name}`;
    }
    get exists() {
      return storageState.files.has(this.path);
    }
    create() {}
    async text() {
      return storageState.files.get(this.path) ?? "";
    }
    async write(content: string) {
      storageState.files.set(this.path, content);
    }
  },
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        iosSharingEnabled: true,
        iosPersonalTeamBuild: false,
      },
    },
  },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

vi.mock("../private-push/nativeBridge", () => ({
  donateNativeShareSuggestion: nativeMocks.donate,
  deleteNativeShareSuggestion: nativeMocks.remove,
}));

import {
  collaborationRoomSuggestionId,
  donateCollaborationRoomShareSuggestion,
  donateOpenClawBotShareSuggestion,
  openClawBotSuggestionId,
  projectSuggestionId,
  resetShareSuggestionCacheForTest,
  resolveSuggestedShareTarget,
} from "./share-suggestions";

describe("share-suggestions", () => {
  beforeEach(() => {
    storageState.files.clear();
    nativeMocks.donate.mockClear();
    nativeMocks.remove.mockClear();
    resetShareSuggestionCacheForTest();
  });

  it("matches BotMainMessage and PrivatePushService SHA-256 base64url digests", async () => {
    const botId = await openClawBotSuggestionId("env-1", "bind-1", "assistant");
    const expectedBotId = NodeCrypto.createHash("sha256")
      .update(JSON.stringify(["env-1", "openclaw", "bind-1", "assistant"]))
      .digest("base64url");
    expect(botId).toBe(expectedBotId);

    const projectId = await projectSuggestionId("env-1", "proj-9");
    const expectedProjectId = NodeCrypto.createHash("sha256")
      .update("env-1\0project\0proj-9")
      .digest("base64url");
    expect(projectId).toBe(expectedProjectId);
  });

  it("donates an OpenClaw bot suggestion and resolves it even before live directories load", async () => {
    await donateOpenClawBotShareSuggestion({
      environmentId: "env-1",
      bindingId: "gw-1",
      agentId: "researcher",
      sessionKey: "agent:researcher:main",
      title: "Researcher",
    });

    const id = await openClawBotSuggestionId("env-1", "gw-1", "researcher");
    expect(nativeMocks.donate).toHaveBeenCalledWith({
      conversationId: id,
      displayName: "Researcher",
      isGroup: false,
      environmentId: "env-1",
      bindingId: "gw-1",
      agentId: "researcher",
      avatarText: null,
    });

    resetShareSuggestionCacheForTest();
    await expect(resolveSuggestedShareTarget(id)).resolves.toEqual({
      kind: "openclaw",
      environmentId: "env-1",
      bindingId: "gw-1",
      agentId: "researcher",
      sessionKey: "agent:researcher:main",
      title: "Researcher",
    });
  });

  it("resolves live notification-only bots, collaboration rooms, and project digests", async () => {
    const botId = await openClawBotSuggestionId("env-2", "gw-2", "coder");
    await expect(
      resolveSuggestedShareTarget(botId, {
        openClawAgents: [
          {
            environmentId: "env-2",
            bindingId: "gw-2",
            agentId: "coder",
            sessionKey: "agent:coder:main",
            title: "Coder",
          },
        ],
      }),
    ).resolves.toEqual({
      kind: "openclaw",
      environmentId: "env-2",
      bindingId: "gw-2",
      agentId: "coder",
      sessionKey: "agent:coder:main",
      title: "Coder",
    });

    await donateCollaborationRoomShareSuggestion({
      environmentId: "env-2",
      roomId: "room-42",
      title: "Design Review",
    });
    const roomId = await collaborationRoomSuggestionId("env-2", "room-42");
    expect(nativeMocks.donate).toHaveBeenCalledWith({
      conversationId: roomId,
      displayName: "Design Review",
      isGroup: true,
    });
    await expect(resolveSuggestedShareTarget(roomId)).resolves.toEqual({
      kind: "room",
      environmentId: "env-2",
      roomId: "room-42",
      title: "Design Review",
    });

    const projId = await projectSuggestionId("env-2", "proj-1");
    await expect(
      resolveSuggestedShareTarget(projId, {
        projects: [{ environmentId: "env-2", projectId: "proj-1" }],
      }),
    ).resolves.toEqual({
      kind: "project",
      environmentId: "env-2",
      projectId: "proj-1",
    });
  });
});
