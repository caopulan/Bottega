import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({
  highlightedLines: null as ReadonlyArray<
    ReadonlyArray<{
      readonly content: string;
      readonly color: string | null;
      readonly fontStyle: number | null;
    }>
  > | null,
}));

type Children = { children?: ReactNode };

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Pressable: ({
    children,
    accessibilityLabel,
    onPress,
  }: Children & { accessibilityLabel?: string; onPress?: () => void }) => (
    <button type="button" aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
  ScrollView: ({ children }: Children) => <div data-scroll-view="true">{children}</div>,
  StyleSheet: {
    hairlineWidth: 1,
    create: <T,>(styles: T) => styles,
  },
  Text: ({ children, selectable }: Children & { selectable?: boolean }) => (
    <span data-rn-text="true" data-selectable={selectable ? "true" : "false"}>
      {children}
    </span>
  ),
  View: ({ children }: Children) => <div>{children}</div>,
}));

vi.mock("@renaissancemind/mobile-source-text", () => ({
  SourceText: ({ children, selectable }: Children & { selectable?: boolean }) => (
    <span data-source-text="true" data-selectable={selectable ? "true" : "false"}>
      {children}
    </span>
  ),
}));

vi.mock("gt-react-native", () => ({
  useGT: () => (text: string) => text,
}));

vi.mock("../components/ui/AppSymbol", () => ({ SymbolView: () => null }));

vi.mock("../features/threads/CopyTextButton", () => ({
  CopyTextButton: (props: { accessibilityLabel: string; text: string }) => (
    <button type="button" aria-label={props.accessibilityLabel} data-copy-text={props.text} />
  ),
}));

vi.mock("../features/threads/markdownCodeHighlightState", () => ({
  useMarkdownCodeHighlight: () => harness.highlightedLines,
}));

vi.mock("../lib/highlights", () => ({
  withTokenStarts: (
    lines: ReadonlyArray<
      ReadonlyArray<{
        readonly content: string;
        readonly color: string | null;
        readonly fontStyle: number | null;
      }>
    >,
  ) => {
    let offset = 0;
    return lines.map((line, index) => {
      if (index > 0) offset += 1;
      return line.map((token) => {
        const start = offset;
        offset += token.content.length;
        return { token, start };
      });
    });
  },
}));

import { HighlightedCodeBlock } from "./HighlightedCodeBlock";
import type { NativeMarkdownTextStyle } from "./SelectableMarkdownText.types";

const TEXT_STYLE: NativeMarkdownTextStyle = {
  color: "#111111",
  strongColor: "#000000",
  mutedColor: "#666666",
  linkColor: "#0055cc",
  inlineCodeColor: "#333333",
  codeColor: "#111111",
  codeBackgroundColor: "#f3f3f3",
  codeBlockBackgroundColor: "#f5f5f5",
  fileTextColor: "#111111",
  quoteMarkerColor: "#cccccc",
  dividerColor: "#dddddd",
  fontSize: 15,
  lineHeight: 22,
  fontFamily: "System",
  headingFontFamily: "System",
  boldFontFamily: "System",
};

const CODE_STYLE = {
  color: "#111111",
  backgroundColor: "#f5f5f5",
  fontFamily: "Menlo",
  fontSize: 13.5,
  lineHeight: 20,
  padding: 12,
};

afterEach(() => {
  harness.highlightedLines = null;
});

function renderBlock(props: { code: string; fence: string; language: string }) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(
      <HighlightedCodeBlock
        code={props.code}
        fence={props.fence}
        language={props.language}
        complete
        scheme="light"
        textStyle={TEXT_STYLE}
        codeStyle={CODE_STYLE}
      />,
    );
  });
  return {
    container,
    unmount: () => act(() => root.unmount()),
  };
}

describe("HighlightedCodeBlock", () => {
  it("renders selectable code text while keeping header chrome non-selectable", () => {
    harness.highlightedLines = [
      [
        { content: "const", color: "#cf222e", fontStyle: null },
        { content: " x = 1;", color: null, fontStyle: null },
      ],
      [{ content: "console.log(x);", color: null, fontStyle: null }],
    ];
    const screen = renderBlock({
      code: "const x = 1;\nconsole.log(x);",
      fence: "ts",
      language: "typescript",
    });
    try {
      const headerLabel = screen.container.querySelector('[data-rn-text="true"]');
      expect(headerLabel?.textContent).toBe("TypeScript");
      expect(headerLabel?.getAttribute("data-selectable")).toBe("false");

      const rootSource = screen.container.querySelector(
        '[data-source-text="true"][data-selectable="true"]',
      );
      expect(rootSource?.textContent).toBe("const x = 1;\nconsole.log(x);");

      const copyButton = screen.container.querySelector('button[aria-label="Copy code"]');
      expect(copyButton?.getAttribute("data-copy-text")).toBe("const x = 1;\nconsole.log(x);");
    } finally {
      screen.unmount();
    }
  });

  it("renders unlabeled code fences as selectable plain text with an empty header label", () => {
    const screen = renderBlock({
      code: "hello world",
      fence: "",
      language: "text",
    });
    try {
      const headerLabel = screen.container.querySelector('[data-rn-text="true"]');
      expect(headerLabel?.textContent).toBe("");
      expect(headerLabel?.getAttribute("data-selectable")).toBe("false");

      const rootSource = screen.container.querySelector(
        '[data-source-text="true"][data-selectable="true"]',
      );
      expect(rootSource?.textContent).toBe("hello world");
    } finally {
      screen.unmount();
    }
  });
});
