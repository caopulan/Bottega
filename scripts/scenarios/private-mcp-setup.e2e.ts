import { expect } from "e2e";
import { test, WEB } from "./t3.ts";

test(
  "A local environment can set up an MCP client without Bottega Connect",
  WEB,
  async ({ t3, app, screen }) => {
    await t3.project("demo");
    await t3.open("/settings/access");
    await screen.getByRole("button", "Use in another app (MCP)", { exact: true }).tap();
    const dialog = screen.getByRole("dialog", /^Use Bottega in another app/);
    await app.screenshot("mcp-setup-entry");
    await expect(dialog.getByRole("button", "Grok Bot")).toBeVisible();
    await dialog.getByRole("button", "Grok Bot").tap();
    await dialog.getByRole("button", "Next", { exact: true }).tap();
    await expect(dialog.getByRole("radio", "Read only")).toBeChecked();
    await dialog.getByRole("button", "Next", { exact: true }).tap();
    await expect(dialog.getByText(/http:\/\/127\.0\.0\.1:\d+\/mcp/)).toBeVisible();
    await expect(dialog.getByRole("button", "Get code")).toBeVisible();
    await app.screenshot("mcp-setup-connect");
    await dialog.getByRole("button", "Get code", { exact: true }).tap();
    await expect(dialog.getByRole("button", "Copy Code", { exact: true })).toBeVisible();
  },
);
