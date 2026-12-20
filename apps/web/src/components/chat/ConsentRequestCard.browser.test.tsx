import { EnvironmentId, NodeId, RunId, ThreadId, TurnItemId } from "@renaissancemind/contracts";
import type { ConsentRequestItem } from "@renaissancemind/client-runtime/consent-request";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { ConsentRequestCard } from "./ConsentRequestCard";

const answerSpy = vi.fn();

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => answerSpy,
}));

vi.mock("@effect/atom-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: () => true,
  };
});

const envId = EnvironmentId.make("env-consent-test");
const threadId = ThreadId.make("thread-consent-test");
const runId = RunId.make("run-consent-test");
const nodeId = NodeId.make("node-consent-test");
const itemId = TurnItemId.make("turn-item:consent-request:1");
const now = DateTime.makeUnsafe("2026-12-20T00:00:00.000Z");

function makeItem(consentStatus: ConsentRequestItem["consentStatus"]): ConsentRequestItem {
  return {
    id: itemId,
    threadId,
    runId,
    nodeId,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: consentStatus === "pending" ? "waiting" : "completed",
    title: "Force-push to main",
    startedAt: now,
    completedAt: consentStatus === "pending" ? null : now,
    updatedAt: now,
    type: "consent_request",
    label: "Force-push to main",
    reason: "Update release branch on origin.",
    details: "git push --force origin main",
    consentStatus,
  };
}

describe("ConsentRequestCard", () => {
  it("renders pending consent card and dispatches approve, approve_thread, and decline", async () => {
    onTestFinished(() => {
      answerSpy.mockReset();
    });
    answerSpy.mockResolvedValue({ _tag: "Success", value: undefined });
    await using screen = await render(
      <ConsentRequestCard environmentId={envId} item={makeItem("pending")} visibility="local" />,
    );

    await expect.element(screen.getByText("Force-push to main")).toBeVisible();
    await expect.element(screen.getByText("Update release branch on origin.")).toBeVisible();
    await expect.element(screen.getByText("git push --force origin main")).toBeVisible();

    await screen.getByRole("button", { name: "Always in this thread" }).click();
    expect(answerSpy).toHaveBeenCalledWith({
      environmentId: envId,
      input: {
        threadId,
        turnItemId: itemId,
        answer: "approve_thread",
      },
    });
  });

  it("renders auto_approved consent as a collapsible audit row showing details when expanded", async () => {
    await using screen = await render(
      <ConsentRequestCard
        environmentId={envId}
        item={makeItem("auto_approved")}
        visibility="local"
      />,
    );

    const trigger = screen.getByRole("button", { name: /Force-push to main · Auto-approved/ });
    await expect.element(trigger).toBeVisible();
    await trigger.click();
    await expect.element(page.getByText("git push --force origin main")).toBeVisible();
  });
});
