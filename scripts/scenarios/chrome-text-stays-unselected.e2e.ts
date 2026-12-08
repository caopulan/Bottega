/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Dragging across app labels leaves text unselected",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const project = await t3.project("demo");
    const message = "Copy this conversation text";
    const thread = await t3.thread({ project, title: "Selection check", messages: [message] });
    await t3.open(thread);
    await screen.getByRole("button", /^Agent Copy this conversation/).tap();

    const dragAcrossText = async (selector: string) => {
      await browser.locator(selector).waitFor();
      const { left, right, y } = await browser.evaluate((selector) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing text: ${selector}`);
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right, top, height } = range.getBoundingClientRect();
        window.getSelection()?.removeAllRanges();
        return { left, right, y: top + height / 2 };
      }, selector);
      await browser.mouse.move(left + 1, y);
      await browser.mouse.down();
      try {
        await browser.mouse.move(right - 1, y);
      } finally {
        await browser.mouse.up();
      }
      return browser.evaluate(() => window.getSelection()?.toString() ?? "");
    };

    expect(await dragAcrossText("[data-user-message-body] p")).toBe(message);

    await t3.open("/settings/general");
    const selection = await dragAcrossText('nav[aria-label="Settings breadcrumb"] [aria-current]');
    await app.screenshot("settings-breadcrumb-after-drag");
    expect(selection).toBe("");

    const search = screen.getByRole("combobox", "Search settings");
    await search.tap();
    await browser.keyboard.type("language");
    await browser.keyboard.press("ControlOrMeta+A");
    await browser.keyboard.type("voice");
    await expect(search).toHaveValue("voice");
  },
);
