import type { RootContent } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { remarkKeepWindowsProsePaths } from "@renaissancemind/shared/markdownWindowsPaths";

export interface MarkdownTableCell {
  readonly offset: number;
  readonly markdown: string;
  readonly text: string;
}

export interface MarkdownTableData {
  readonly source: string;
  readonly rows: ReadonlyArray<ReadonlyArray<MarkdownTableCell>>;
  readonly alignments: ReadonlyArray<"left" | "center" | "right">;
}

export type MarkdownTableSegment =
  | {
      readonly kind: "markdown";
      readonly start: number;
      readonly markdown: string;
      readonly taskListOffset: number;
    }
  | { readonly kind: "table"; readonly start: number; readonly table: MarkdownTableData };

interface TableCellNode {
  readonly type: string;
  readonly checked?: boolean | null;
  readonly value?: string;
  readonly alt?: string | null;
  readonly children?: ReadonlyArray<TableCellNode>;
  readonly position?: {
    readonly start: { readonly offset?: number };
    readonly end: { readonly offset?: number };
  };
}

interface TableNode extends TableCellNode {
  readonly type: "table";
  readonly align?: ReadonlyArray<"left" | "center" | "right" | null>;
  readonly children: ReadonlyArray<TableCellNode>;
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkKeepWindowsProsePaths);

function nodeText(node: TableCellNode): string {
  if (node.type === "html") return "";
  if (node.type === "break") return " ";
  if (node.type === "image") return node.alt ?? "";
  if (node.value !== undefined) return node.value;
  return (node.children ?? []).map(nodeText).join("");
}

function tableData(markdown: string, node: TableNode): MarkdownTableData {
  const start = node.position?.start.offset ?? 0;
  const end = node.position?.end.offset ?? markdown.length;
  const rows = node.children.map((row) =>
    (row.children ?? []).map((cell) => {
      const start = cell.position?.start.offset;
      const end = cell.position?.end.offset;
      return {
        offset: start ?? -1,
        markdown:
          start === undefined || end === undefined
            ? nodeText(cell)
            : markdown
                .slice(start, end)
                .replace(/^\s*\|\s*/, "")
                .replace(/\s*\|\s*$/, "")
                .trim(),
        text: nodeText(cell).replace(/\s+/g, " ").trim(),
      };
    }),
  );
  return {
    source: markdown.slice(start, end).trim(),
    rows,
    alignments: Array.from(
      { length: Math.max(0, ...rows.map((row) => row.length)) },
      (_, index) => node.align?.[index] ?? "left",
    ),
  };
}

function countTaskListItems(node: RootContent | TableCellNode): number {
  let count =
    node.type === "listItem" && typeof (node as TableCellNode).checked === "boolean" ? 1 : 0;
  if ("children" in node && Array.isArray(node.children)) {
    for (const child of node.children as ReadonlyArray<RootContent>) {
      count += countTaskListItems(child);
    }
  }
  return count;
}

export function splitMarkdownTables(markdown: string): ReadonlyArray<MarkdownTableSegment> {
  if (!markdown.includes("|")) {
    return [{ kind: "markdown", start: 0, markdown, taskListOffset: 0 }];
  }
  // Only split top-level tables; tables nested inside blockquotes or list items stay inside their container.
  const root = parser.parse(markdown);
  const topLevelTables: Array<{ readonly node: TableNode; readonly taskListOffset: number }> = [];
  let taskItems = 0;
  for (const child of root.children) {
    if (child.type === "table") {
      topLevelTables.push({ node: child as unknown as TableNode, taskListOffset: taskItems });
    } else {
      taskItems += countTaskListItems(child);
    }
  }
  if (topLevelTables.length === 0) {
    return [{ kind: "markdown", start: 0, markdown, taskListOffset: 0 }];
  }
  const segments: MarkdownTableSegment[] = [];
  let offset = 0;
  let segmentTaskOffset = 0;
  for (const { node: table, taskListOffset } of topLevelTables) {
    const start = table.position?.start.offset ?? offset;
    const end = table.position?.end.offset ?? markdown.length;
    if (start > offset) {
      const before = markdown.slice(offset, start);
      if (before.trim().length > 0) {
        segments.push({
          kind: "markdown",
          start: offset,
          markdown: before,
          taskListOffset: segmentTaskOffset,
        });
      }
    }
    segments.push({ kind: "table", start, table: tableData(markdown, table) });
    offset = end;
    segmentTaskOffset = taskListOffset;
  }
  const rest = markdown.slice(offset);
  if (rest.trim().length > 0) {
    segments.push({
      kind: "markdown",
      start: offset,
      markdown: rest,
      taskListOffset: segmentTaskOffset,
    });
  }
  return segments.length > 0
    ? segments
    : [{ kind: "markdown", start: 0, markdown, taskListOffset: 0 }];
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function markdownTableToCsv(table: MarkdownTableData): string {
  return table.rows.map((row) => row.map((cell) => escapeCsv(cell.text)).join(",")).join("\n");
}

export function markdownTableToHtml(table: MarkdownTableData): string {
  const [header = [], ...body] = table.rows;
  const row = (cells: ReadonlyArray<MarkdownTableCell>, header: boolean) =>
    `<tr>${cells.map((cell) => `<${header ? "th" : "td"}>${escapeHtml(cell.text)}</${header ? "th" : "td"}>`).join("")}</tr>`;
  return `<table><thead>${row(header, true)}</thead><tbody>${body.map((cells) => row(cells, false)).join("")}</tbody></table>`;
}

const WIDE_SYMBOL = /\p{Emoji_Presentation}|\ufe0f|\p{Regional_Indicator}|\u20e3/u;
const WIDE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x2e80, 0x3029],
  [0x302e, 0x3098],
  [0x309b, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x16fe0, 0x16fe3],
  [0x16ff0, 0x191d2],
  [0x1aff0, 0x1b2fb],
  [0x20000, 0x2fffd],
  [0x30000, 0x3fffd],
];

function charDisplayWidth(segment: string): number {
  const codePoint = segment.codePointAt(0)!;
  const wide =
    WIDE_SYMBOL.test(segment) ||
    WIDE_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end);
  return wide ? 2 : 1;
}

export function monospaceWidth(text: string): number {
  let width = 0;
  for (const segment of Array.from(text)) {
    width += charDisplayWidth(segment);
  }
  return width;
}

export function wrapTableCellText(text: string, maxUnits: number): ReadonlyArray<string> {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [""];
  const limit = Math.max(2, maxUnits);
  const lines: string[] = [];
  let line = "";
  let lineWidth = 0;
  const flush = () => {
    const out = line.trimEnd();
    if (out.length > 0) lines.push(out);
    line = "";
    lineWidth = 0;
  };
  for (const segment of Array.from(trimmed)) {
    const width = charDisplayWidth(segment);
    if (lineWidth === 0 && segment === " ") continue;
    if (lineWidth + width > limit && lineWidth > 0) {
      const breakIndex = line.lastIndexOf(" ");
      if (breakIndex > 0 && segment !== " ") {
        lines.push(line.slice(0, breakIndex).trimEnd());
        const carry = line.slice(breakIndex + 1);
        line = carry + segment;
        lineWidth = monospaceWidth(line);
      } else {
        flush();
        if (segment !== " ") {
          line = segment;
          lineWidth = width;
        }
      }
      continue;
    }
    line += segment;
    lineWidth += width;
  }
  flush();
  return lines.length > 0 ? lines : [""];
}

function pad(cell: MarkdownTableCell, width: number, align: "left" | "center" | "right"): string {
  const gap = Math.max(0, width - monospaceWidth(cell.text));
  if (align === "right") return " ".repeat(gap) + cell.text;
  if (align === "center") {
    const left = Math.floor(gap / 2);
    return " ".repeat(left) + cell.text + " ".repeat(gap - left);
  }
  return cell.text + " ".repeat(gap);
}

export function markdownTableToChatText(table: MarkdownTableData): string {
  if (table.rows.length === 0) return "";
  const columns = Math.max(...table.rows.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(1, ...table.rows.map((row) => monospaceWidth(row[column]?.text ?? ""))),
  );
  const line = (cells: ReadonlyArray<MarkdownTableCell>) =>
    widths
      .map((width, column) =>
        pad(
          cells[column] ?? { offset: -1, markdown: "", text: "" },
          width,
          table.alignments[column] ?? "left",
        ),
      )
      .join("  ")
      .trimEnd();
  const [header = [], ...body] = table.rows;
  const aligned = [
    line(header),
    widths.map((width) => "-".repeat(width)).join("  "),
    ...body.map(line),
  ].join("\n");
  const longestFence = Math.max(
    3,
    ...[...aligned.matchAll(/`+/g)].map((match) => match[0].length + 1),
  );
  const fence = "`".repeat(longestFence);
  return `${fence}\n${aligned}\n${fence}`;
}
