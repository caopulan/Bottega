import type { OpenClawChat, OpenClawOutboxAction } from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawQueue } from "./OpenClawQueue";

it("collapses long queues and dispatches outbox edit, reorder, and pending steer actions", async () => {
  const changes: Array<{ op: typeof OpenClawOutboxAction.Type; sessionId?: string }> = [];
  const pendingCalls: Array<{ id: string; action: "steer" | "remove" }> = [];
  const chat: typeof OpenClawChat.Type = {
    sessionKey: "agent:research:main",
    sessionId: "session-1",
    earlier: null,
    active: true,
    activeRunIds: ["run-1"],
    liveReplies: [{ runId: "run-1", text: "Working" }],
    messages: [],
    approvals: [],
    questions: [],
    inputCapabilities: { attachments: true, queue: true, steer: true, dismiss: true },
    outbox: [
      {
        id: "o1",
        sessionId: "session-1",
        revision: 1,
        state: "queued",
        text: "First queued prompt",
        attachments: [],
      },
      {
        id: "o2",
        sessionId: "session-1",
        revision: 2,
        state: "queued",
        text: "Second queued prompt",
        attachments: [],
      },
      {
        id: "o3",
        sessionId: "session-1",
        revision: 3,
        state: "failed",
        text: "Failed third prompt",
        error: "Gateway timeout",
        attachments: [],
      },
    ],
    pendingInputs: [
      {
        id: "p1",
        runId: "run-2",
        state: "queued",
        text: "Fourth server-queued prompt",
        canSteer: true,
      },
    ],
  };

  await using screen = await render(
    <OpenClawQueue
      chat={chat}
      disabled={false}
      change={(op, sessionId) => changes.push({ op, ...(sessionId ? { sessionId } : {}) })}
      pending={(id, action) => pendingCalls.push({ id, action })}
    />,
  );

  await expect.element(screen.getByText("First queued prompt")).toBeVisible();
  await expect.element(screen.getByText("Fourth server-queued prompt")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Show all 4 queued" }));
  await expect.element(screen.getByText("Fourth server-queued prompt")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Move down" }).first());
  expect(changes).toContainEqual({
    op: { itemId: "o1", revision: 1, action: "later" },
  });

  await userEvent.click(screen.getByRole("button", { name: "Edit" }).first());
  const editBox = screen.getByRole("textbox", { name: "Edit queued message" });
  await userEvent.clear(editBox);
  await userEvent.type(editBox, "Updated first prompt");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(changes).toContainEqual({
    op: { itemId: "o1", revision: 1, action: "edit", text: "Updated first prompt" },
  });

  const sendNowButtons = screen.getByRole("button", { name: "Send now" }).elements();
  await userEvent.click(sendNowButtons[sendNowButtons.length - 1]!);
  expect(pendingCalls).toEqual([{ id: "p1", action: "steer" }]);
});
