import { describe, expect, it } from "vite-plus/test";

import {
  markdownTableToChatText,
  markdownTableToCsv,
  markdownTableToHtml,
  monospaceWidth,
  splitMarkdownTables,
  wrapTableCellText,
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
    expect(splitMarkdownTables(markdown)).toEqual([
      { kind: "markdown", start: 0, markdown, taskListOffset: 0 },
    ]);
  });

  it("keeps tables nested inside blockquotes or list items intact", () => {
    const quoted = `> Intro\n>\n> | A | B |\n> | --- | --- |\n> | 1 | 2 |`;
    expect(splitMarkdownTables(quoted)).toEqual([
      { kind: "markdown", start: 0, markdown: quoted, taskListOffset: 0 },
    ]);

    const listed = `- Item\n\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |`;
    expect(splitMarkdownTables(listed)).toEqual([
      { kind: "markdown", start: 0, markdown: listed, taskListOffset: 0 },
    ]);
  });

  it("tracks preceding task list checkbox counts across split tables", () => {
    const markdown = `- [x] First\n- [ ] Second\n\n${table}\n\n- [ ] Third`;
    const segments = splitMarkdownTables(markdown);
    expect(segments.map((segment) => segment.kind)).toEqual(["markdown", "table", "markdown"]);
    expect(segments[0]).toMatchObject({ kind: "markdown", taskListOffset: 0 });
    expect(segments[2]).toMatchObject({ kind: "markdown", taskListOffset: 2 });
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

  it("measures and wraps CJK and Latin cell text by display width", () => {
    expect(monospaceWidth("战役星级目标配置")).toBe(16);
    expect(monospaceWidth("attrs")).toBe(5);
    expect(wrapTableCellText("305条，其中100条修改", 11)).toEqual(["305条，其中", "100条修改"]);
    expect(wrapTableCellText("alpha beta gamma", 10)).toEqual(["alpha beta", "gamma"]);
  });
});
