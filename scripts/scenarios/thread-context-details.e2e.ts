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
    const panel = screen.getByRole("region", "Context window");
    await expect(panel).toContainText("Usage not reported");
    const toolResult = screen.getByRole("button", /^Tool Results.*Items/i);
    await toolResult.tap();
    await screen.getByRole("button", /^Tool results.*requestId.*keep-me/i).tap();
    await expect(panel).toContainText('"requestId":"keep-me"');
    await app.screenshot("context-browser");
    await screen.getByRole("button", "Usage breakdown").tap();
    await expect(panel).toContainText("Tool calls and results 1 item");
    await screen.getByRole("button", "Close Context window").tap();
    await expect(panel).not.toBeVisible();
    await screen.getByRole("button", "Context: Usage not reported").tap();
    await expect(panel).toContainText("Context Browser");
    await expect(toolResult).toBeVisible();
  },
);
