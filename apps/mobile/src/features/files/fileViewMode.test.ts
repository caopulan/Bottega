import { describe, expect, it, vi } from "vite-plus/test";

import { fileViewModeToggleAction, resolveWorkspaceFileViewMode } from "./fileViewMode";

describe("resolveWorkspaceFileViewMode", () => {
  it.each([
    ["README.md", null, null, { activeMode: "preview", renderedMode: "markdown" }],
    ["docs/guide.mdx", null, null, { activeMode: "preview", renderedMode: "markdown" }],
    ["README.md", 42, null, { activeMode: "source", renderedMode: "markdown" }],
    [
      "README.md",
      null,
      { path: "README.md", line: null, mode: "source" as const },
      { activeMode: "source", renderedMode: "markdown" },
    ],
    [
      "README.md",
      42,
      { path: "README.md", line: null, mode: "preview" as const },
      { activeMode: "source", renderedMode: "markdown" },
    ],
    [
      "README.md",
      42,
      { path: "README.md", line: 42, mode: "preview" as const },
      { activeMode: "preview", renderedMode: "markdown" },
    ],
    ["data.csv", null, null, { activeMode: "preview", renderedMode: "table" }],
    ["data.csv", 8, null, { activeMode: "source", renderedMode: "table" }],
    ["index.html", null, null, { activeMode: "preview", renderedMode: "html" }],
    ["manual.pdf", null, null, { activeMode: "preview", renderedMode: null }],
    ["forms/申请表.doc", null, null, { activeMode: "preview", renderedMode: null }],
    ["sheets/budget.xls", null, null, { activeMode: "preview", renderedMode: null }],
    ["slides/deck.ppt", null, null, { activeMode: "preview", renderedMode: null }],
    ["docs/notes.pages", null, null, { activeMode: "preview", renderedMode: null }],
    ["diagram.svg", null, null, { activeMode: "preview", renderedMode: null }],
    ["src/index.ts", null, null, { activeMode: "source", renderedMode: null }],
  ] as const)("resolves %s (line=%s) view mode", (path, targetLine, override, expected) => {
    expect(resolveWorkspaceFileViewMode({ path, targetLine, override })).toEqual(expected);
  });
});

describe("fileViewModeToggleAction", () => {
  it("switches icon and label between rendered markdown and plain source", () => {
    const onPress = vi.fn();
    expect(fileViewModeToggleAction({ renderedMode: "markdown", rendered: true, onPress })).toEqual(
      {
        accessibilityLabel: "Show markdown source",
        icon: "chevron.left.forwardslash.chevron.right",
        separateBackground: false,
        onPress,
      },
    );
    expect(
      fileViewModeToggleAction({ renderedMode: "markdown", rendered: false, onPress }),
    ).toEqual({
      accessibilityLabel: "Show rendered markdown",
      icon: "eye",
      separateBackground: false,
      onPress,
    });
    expect(fileViewModeToggleAction({ renderedMode: null, rendered: false, onPress })).toBeNull();
  });
});
