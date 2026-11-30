import { describe, expect, it } from "vite-plus/test";

import {
  markdownTableToChatText,
  markdownTableToCsv,
  markdownTableToHtml,
  splitMarkdownTables,
} from "./markdownTables";

const table = `| Name | Value |
| --- | ---: |
| **A** | "x" |`;

describe("Markdown table extraction and export", () => {
  it("keeps surrounding blocks and both forms of each cell", () => {
    const segments = splitMarkdownTables(`Intro\n\n${table}\n\nOutro`);
    expect(segments.map((segment) => segment.kind)).toEqual(["markdown", "table", "markdown"]);
    const extracted = segments[1];
    if (extracted?.kind !== "table") throw new Error("Expected a table");
    expect(extracted.table.rows[1]?.[0]).toEqual({
      offset: expect.any(Number),
      markdown: "**A**",
      text: "A",
    });
    expect(extracted.table.alignments).toEqual(["left", "right"]);
  });

  it("does not split table-like text inside a code fence", () => {
    const markdown = `\`\`\`md\n${table}\n\`\`\``;
    expect(splitMarkdownTables(markdown)).toEqual([{ kind: "markdown", start: 0, markdown }]);
  });

  it("exports CSV and HTML with escaped cells", () => {
    const extracted = splitMarkdownTables(table)[0];
    if (extracted?.kind !== "table") throw new Error("Expected a table");
    expect(markdownTableToCsv(extracted.table)).toBe('Name,Value\nA,"""x"""');
    expect(markdownTableToHtml(extracted.table)).toContain("<th>Name</th>");
    expect(markdownTableToHtml(extracted.table)).toContain('<td>"x"</td>');
  });

  it("aligns chat text and preserves wide characters", () => {
    const extracted = splitMarkdownTables(`| 项目 | Value |
| --- | --- |
| 测试 | x |`)[0];
    if (extracted?.kind !== "table") throw new Error("Expected a table");
    const chat = markdownTableToChatText(extracted.table);
    expect(chat.startsWith("```\n")).toBe(true);
    expect(chat.endsWith("\n```")).toBe(true);
    expect(chat).toContain("项目  Value");
    expect(chat).toContain("测试  x");
  });
});
