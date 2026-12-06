import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawTranscript } from "./OpenClawTranscript";

it("opens a webhook in the timeline and keeps the assistant response separate", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          id: "hook",
          role: "system",
          source: "webhook",
          text: "Import finished\n\n**Report available**\n[View report](https://example.org/report)",
          at: 0,
        },
        { id: "reply", role: "assistant", text: "I checked the report.", at: 0 },
      ]}
    />,
  );
  const notice = screen.getByRole("button", { name: "Webhook · Import finished" });
  await expect.element(notice).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("I checked the report.")).toBeVisible();
  expect(screen.container.querySelector("[data-user-message-bubble]")).toBeNull();
  await userEvent.click(notice);
  await expect.element(screen.getByText("Report available")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "View report" })).toBeVisible();
  expect(screen.container.querySelector("strong + br")).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.element(notice).toHaveAttribute("aria-expanded", "false");
});

it("renders legacy messages, tools and streaming Markdown through the conversation components", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        { id: "old", role: "user", text: "Compare **both** versions.", at: 0 },
        {
          id: "call",
          role: "tool",
          text: "Only in the result",
          at: 0,
          presentation: { kind: "tool", title: "Read report", status: "failed" },
        },
        { id: "reset", role: "system", text: "Reset", at: 0, presentation: { kind: "reset" } },
      ]}
      liveReplies={[{ runId: "live", text: "The **new** version." }]}
    />,
  );
  expect(screen.container.querySelector("[data-user-message-bubble] strong")?.textContent).toBe(
    "both",
  );
  await expect.element(screen.getByText("Session reset")).toBeVisible();
  await expect.element(screen.getByText("new", { exact: true })).toBeVisible();
  const tool = screen.getByRole("button", { name: /Read report.*Failed/ });
  await expect.element(tool).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(tool);
  await expect.element(screen.getByText("Only in the result")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(tool).toHaveAttribute("aria-expanded", "false");
});
