import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawTranscript } from "./OpenClawTranscript";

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
