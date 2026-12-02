// @effect-diagnostics-next-line nodeBuiltinImport:off - one fixture page for the server's browser to load
import * as NodeHttp from "node:http";

import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

const PAGE = `<!doctype html>
<title>Dialog page</title>
<body>Dialog check<script>
  const events = new EventSource("/events");
  events.onmessage = (event) => alert(event.data === "flag"
    ? "Flag row?" + " ".repeat(3989) + "🇺🇸"
    : "Delete row?" + " ".repeat(3988) + "😀");
</script></body>`;

test(
  "A long Browser dialog message does not end in a broken character",
  WEB,
  async ({ t3, app, browser, screen }) => {
    const events = Promise.withResolvers<NodeHttp.ServerResponse>();
    const server = NodeHttp.createServer((request, response) => {
      if (request.url === "/events") {
        response.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
        });
        response.flushHeaders();
        events.resolve(response);
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(PAGE);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (address === null || typeof address === "string") throw new Error("No page port.");
      const project = await t3.project("demo");
      const thread = await t3.thread({ project, title: "Dialog check", messages: ["first"] });
      await t3.open(thread);

      await screen.getByRole("button", "Toggle right panel").tap();
      await screen.getByRole("button", "Browser B").tap();
      await screen
        .getByRole("textbox", "Search or enter URL")
        .fill(`http://127.0.0.1:${address.port}/`);
      await browser.keyboard.press("Enter");
      await expect(screen.getByText("Dialog page")).toBeVisible();

      const inputEnabled = await browser.evaluate(
        () => document.querySelector('textarea[aria-label="Browser page"]:enabled') !== null,
      );
      if (!inputEnabled) await screen.getByRole("button", "Take control").tap();
      await expect(screen.getByRole("button", "Release control")).toBeVisible();

      const stream = await events.promise;
      stream.write("data: emoji\n\n");
      await screen
        .getByRole("dialog", "Browser dialog")
        .getByText(/^Delete row\?/)
        .waitFor();
      try {
        // Half an emoji stays a lone surrogate in the DOM, which a text match reads past.
        const message = await browser.evaluate(
          () => document.querySelector('[aria-label="Browser dialog"] p')?.textContent ?? "",
        );
        expect(message.startsWith("Delete row?") && message.isWellFormed()).toBe(true);
      } finally {
        await app.screenshot("browser-dialog");
      }

      await screen.getByRole("button", "Dismiss").tap();
      stream.write("data: flag\n\n");
      await screen
        .getByRole("dialog", "Browser dialog")
        .getByText(/^Flag row\?/)
        .waitFor();
      try {
        const message = await browser.evaluate(
          () => document.querySelector('[aria-label="Browser dialog"] p')?.textContent ?? "",
        );
        expect(message.trimEnd()).toBe("Flag row?");
      } finally {
        await app.screenshot("browser-dialog-flag");
      }
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);
