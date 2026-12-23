import { expect, it } from "vite-plus/test";
import { webhookLinkFooter } from "./webhookLinks";

it("gives trailing notice links individual tap targets without changing the preceding Markdown", () => {
  const body = "**Ready**\nSource: inbox";
  const markdown = body + "\n[Report](https://example.org/report)\n\n[Email](mailto:a@example.org)";
  const result = webhookLinkFooter(markdown);
  expect(result.body).toBe(body);
  expect(result.links.map(({ label, href }) => [label, href])).toEqual([
    ["Report", "https://example.org/report"],
    ["Email", "mailto:a@example.org"],
  ]);
});

it("leaves inline links, code examples and links nested in lists in their original document", () => {
  for (const markdown of [
    "Ready\n[Thread](bottega-thread://v1/abc)",
    "[Chat](http://localhost:3773/bots?env=mac&room=design)",
    "See [Report](https://example.org).",
    "    [Report](https://example.org)",
    "- Report\n  [Download](https://example.org)",
    "See [report][id]\n\n[id]: https://example.org",
    "[with **emphasis**](https://example.org)",
  ]) {
    expect(webhookLinkFooter(markdown)).toEqual({ body: markdown, links: [] });
  }
});
