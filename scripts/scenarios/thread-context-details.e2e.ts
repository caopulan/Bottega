import { expect } from "e2e";
import { test, WEB } from "./t3.ts";

test(
  "Context details measure saved messages and tool output when the agent omits token usage",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("context");
    const thread = await t3.thread({
      project,
      title: "Inspect context",
      model: "command-output",
      messages: ["Print the JSON"],
    });
    await t3.open(thread);
    await expect(screen.getByText("The command printed one JSON line.")).toBeVisible();
    await browser.keyboard.press("ControlOrMeta+k");
    await screen
      .getByPlaceholder("Search commands, projects, and threads...")
      .fill("View context details");
    await screen.getByRole("option", "View context details", { exact: false }).tap();
    const dialog = screen.getByRole("dialog", "Context window");
    await expect(dialog).toContainText("Usage not reported");
    await expect(dialog).toContainText("User messages");
    await expect(dialog).toContainText("Agent messages and plans");
    await expect(dialog).toContainText("Tool calls and results");
    await expect(dialog).toContainText("Tool calls and results 1 item");
    await app.screenshot("context-details");
    await browser.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await t3.open("/settings/appearance");
    await screen.getByRole("button", /^Thread details:/).tap();
    await screen.getByRole("menuitemcheckbox", "Context window").tap();
    await t3.open(thread);
    await screen.getByRole("button", "Context: Usage not reported").tap();
    await expect(dialog).toContainText("Tool calls and results 1 item");
  },
);
