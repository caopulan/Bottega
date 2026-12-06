import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawTranscript } from "./OpenClawTranscript";

it("distinguishes two notices from one sender and expands them independently", async () => {
  const origin = {
    role: "system",
    source: "webhook",
    senderLabel: "Build service",
    at: 0,
  } as const;
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          ...origin,
          id: "archive",
          text: "Release archived\n\nThe archive contains twelve files.",
        },
        { ...origin, id: "review", text: "Review requested\n\nTwo files need a review." },
      ]}
    />,
  );
  const archive = screen.getByRole("button", { name: /Release archived/ });
  const review = screen.getByRole("button", { name: /Review requested/ });
  await expect.element(archive).toHaveAttribute("aria-expanded", "false");
  await expect.element(review).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(archive);
  await expect.element(screen.getByText("The archive contains twelve files.")).toBeVisible();
  await expect.element(review).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(review);
  await userEvent.click(archive);
  await expect.element(review).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Two files need a review.")).toBeVisible();
});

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
  expect(screen.getByText("Import finished", { exact: true }).elements()).toHaveLength(1);
  await expect.element(screen.getByText("Report available")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "View report" })).toBeVisible();
  expect(screen.container.querySelector("strong + br")).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.element(notice).toHaveAttribute("aria-expanded", "false");
});

it("opens an attachment-only notice and leaves an empty notice static", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          id: "files",
          role: "system",
          source: "webhook",
          text: "",
          at: 0,
          presentation: {
            kind: "content",
            parts: [
              { type: "file", name: "weekly.csv" },
              { type: "image", name: "chart.png" },
            ],
          },
        },
        {
          id: "empty",
          role: "system",
          source: "webhook",
          senderLabel: "Empty feed",
          text: "",
          at: 0,
        },
      ]}
    />,
  );
  const files = screen.getByRole("button", { name: /weekly\.csv.*2 attachments/ });
  await expect.element(files).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: /Empty feed/ }).elements()).toHaveLength(0);
  await userEvent.click(files);
  await expect.element(screen.getByText("chart.png")).toBeVisible();
  expect(screen.getByText("weekly.csv", { exact: true }).elements()).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Copy message" }).elements()).toHaveLength(0);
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
