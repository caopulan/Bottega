import { collaborationRoomDraft } from "@renaissancemind/client-runtime/collaboration";
import { openClawChatDraft } from "@renaissancemind/client-runtime/openClawChat";
import { EnvironmentId, ProjectId, ThreadId } from "@renaissancemind/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  enqueueOpenClawAttachmentUpload: vi.fn().mockResolvedValue({ status: "queued" }),
  donateBot: vi.fn().mockResolvedValue(undefined),
  donateRoom: vi.fn().mockResolvedValue(undefined),
  mergeComposerDraftContent: vi.fn().mockResolvedValue({ skippedAttachmentCount: 0 }),
  getComposerDraftSnapshot: vi.fn().mockReturnValue({ text: "", attachments: [] }),
  cleanupUnused: vi.fn(),
  dialogAlert: vi.fn(),
}));

vi.mock("@react-navigation/native", () => ({
  StackActions: {
    replace: (name: string, params?: object) => ({ type: "REPLACE", payload: { name, params } }),
  },
}));

vi.mock("../../lib/uuid", () => ({
  uuidv4: () => "test-uuid-1",
}));

vi.mock("../../lib/rootNavigation", () => ({
  rootNavigationRef: { dispatch: mocks.dispatch },
}));

vi.mock("../../components/ui/Dialog", () => ({
  alert: mocks.dialogAlert,
}));

vi.mock("../bots/openclaw/openClawAttachmentUpload", () => ({
  enqueueOpenClawAttachmentUpload: mocks.enqueueOpenClawAttachmentUpload,
}));

vi.mock("./share-suggestions", () => ({
  donateOpenClawBotShareSuggestion: mocks.donateBot,
  donateCollaborationRoomShareSuggestion: mocks.donateRoom,
}));

vi.mock("../../state/use-composer-drafts", () => ({
  mergeComposerDraftContent: mocks.mergeComposerDraftContent,
  getComposerDraftSnapshot: mocks.getComposerDraftSnapshot,
  scheduleUnusedComposerAttachmentCleanup: mocks.cleanupUnused,
}));

vi.mock("../../state/server", () => ({
  serverEnvironment: {
    configValueAtom: () => ({}),
  },
}));

import { appAtomRegistry } from "../../state/atom-registry";
import type { IncomingShareDraft } from "./incoming-share-model";
import { deliverIncomingShareToChoice } from "./deliverIncomingShare";

const baseShare: IncomingShareDraft = {
  schemaVersion: 1,
  id: "share-1",
  createdAt: "2026-12-10T00:00:00.000Z",
  text: "Please check this spec",
  attachments: [
    {
      id: "att-1",
      type: "file",
      name: "spec.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1200,
      fileUri: "file:///docs/spec.pdf",
    },
  ],
  warnings: [],
};

describe("deliverIncomingShareToChoice", () => {
  beforeEach(() => {
    mocks.dispatch.mockClear();
    mocks.enqueueOpenClawAttachmentUpload.mockClear();
    mocks.donateBot.mockClear();
    mocks.donateRoom.mockClear();
    mocks.mergeComposerDraftContent.mockClear();
    mocks.cleanupUnused.mockClear();
    mocks.dialogAlert.mockClear();
  });

  it("merges text and queues attachments into an OpenClaw bot chat and donates a Siri suggestion", async () => {
    const env = EnvironmentId.make("env-1");
    const target = { bindingId: "gw-1", agentId: "helper", sessionKey: "agent:helper:main" };
    appAtomRegistry.set(openClawChatDraft(env, target), {
      draft: { text: "Draft:", requestId: "old", sessionId: null },
    });
    const consumeShare = vi.fn().mockResolvedValue(undefined);

    await deliverIncomingShareToChoice(
      baseShare,
      { kind: "openclaw", environmentId: env, ...target, title: "Helper" },
      { consumeShare },
    );

    const nextDraft = appAtomRegistry.get(openClawChatDraft(env, target));
    expect(nextDraft?.text).toBe("Draft:\n\nPlease check this spec");
    expect(nextDraft?.adoptSessionOnLoad).toBe(true);
    expect(mocks.enqueueOpenClawAttachmentUpload).toHaveBeenCalledTimes(1);
    expect(consumeShare).toHaveBeenCalledWith("share-1");
    expect(mocks.donateBot).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: env, agentId: "helper", title: "Helper" }),
    );
    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          detail: expect.objectContaining({
            name: "OpenClawWorkspace",
            params: expect.objectContaining({ view: "chat", agentId: "helper" }),
          }),
        }),
      }),
    );
  });

  it("delivers into a collaboration room draft and opens the room", async () => {
    const env = EnvironmentId.make("env-1");
    appAtomRegistry.set(collaborationRoomDraft(env, "room-1"), { draft: null });
    const consumeShare = vi.fn().mockResolvedValue(undefined);

    await deliverIncomingShareToChoice(
      baseShare,
      { kind: "room", environmentId: env, roomId: "room-1", title: "Design Room" },
      { consumeShare },
    );

    expect(appAtomRegistry.get(collaborationRoomDraft(env, "room-1"))?.text).toBe(
      "Please check this spec",
    );
    expect(mocks.enqueueOpenClawAttachmentUpload).toHaveBeenCalledWith(
      expect.objectContaining({ env, draftKey: "room-1" }),
    );
    expect(consumeShare).toHaveBeenCalledWith("share-1");
    expect(mocks.donateRoom).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: env, roomId: "room-1", title: "Design Room" }),
    );
  });

  it("delivers into an existing thread composer draft and selects the thread", async () => {
    const env = EnvironmentId.make("env-1");
    const threadId = ThreadId.make("thread-9");
    const consumeShare = vi.fn().mockResolvedValue(undefined);
    const spyGet = vi.spyOn(appAtomRegistry, "get").mockReturnValueOnce(undefined as never);

    await deliverIncomingShareToChoice(
      baseShare,
      { kind: "thread", environmentId: env, threadId, title: "Fix auth" },
      { consumeShare },
    );
    spyGet.mockRestore();

    expect(mocks.mergeComposerDraftContent).toHaveBeenCalledWith(
      expect.stringContaining("thread-9"),
      expect.objectContaining({
        text: "Please check this spec",
        sourceShareId: "share-1",
      }),
    );
    expect(consumeShare).toHaveBeenCalledWith("share-1");
    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          detail: { name: "Thread", params: { environmentId: env, threadId } },
        }),
      }),
    );
  });

  it("hands project destinations off to a new-task draft without consuming prematurely", async () => {
    const env = EnvironmentId.make("env-1");
    const projectId = ProjectId.make("proj-1");
    const consumeShare = vi.fn().mockResolvedValue(undefined);

    await deliverIncomingShareToChoice(
      baseShare,
      { kind: "project", environmentId: env, projectId, title: "Bottega" },
      { consumeShare },
    );

    expect(consumeShare).not.toHaveBeenCalled();
    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          detail: {
            name: "Thread",
            params: {
              draft: { environmentId: env, projectId, incomingShareId: "share-1" },
            },
          },
        }),
      }),
    );
  });
});
