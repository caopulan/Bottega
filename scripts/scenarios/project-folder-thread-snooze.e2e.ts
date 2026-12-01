import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "a project folder row can snooze a thread and take it back from Snoozed",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("Snooze project");
    const thread = await t3.thread({ project, title: "Review later", messages: ["First"] });
    await t3.open(thread);

    const folderRow = browser.locator('[data-testid="sidebar-row-folder"]').first();
    await expect(folderRow).toContainText("Review later");
    await folderRow.hover();
    await screen.getByRole("button", "Snooze thread", { exact: true }).tap();
    await app.screenshot("project-folder-snooze-menu");
    await browser.locator('[role="menu"] [role="menuitem"]').first().tap();

    const shelf = browser.locator('[data-testid="sidebar-snoozed-shelf-toggle"]');
    await expect(shelf).toContainText("1");
    if ((await shelf.getAttribute("aria-expanded")) !== "true") await shelf.tap();
    const snoozedRow = browser
      .locator('[data-sidebar-row]:has(button[aria-label="Wake thread now"])')
      .last();
    await expect(snoozedRow).toContainText("Review later");
    await snoozedRow.hover();
    await screen.getByRole("button", "Wake thread now", { exact: true }).tap();
    await expect(folderRow).toContainText("Review later");
  },
);
