import { SourceText } from "@renaissancemind/mobile-source-text";
import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Platform, ScrollView, View } from "react-native";
import type { MarkdownStyle } from "react-native-enriched-markdown";

import { CopyTextButton } from "../features/threads/CopyTextButton";
import { useMarkdownCodeHighlight } from "../features/threads/markdownCodeHighlightState";
import { type HighlightScheme, withTokenStarts } from "../lib/highlights";
import { themeColorWithAlpha } from "../lib/mobileTheme";
import { CodeBlockFrame, CodeBlockHeaderButton } from "./CodeBlockFrame";
import type { NativeMarkdownTextStyle } from "./SelectableMarkdownText.types";

// Header names matching enriched-markdown's CodeBlockLanguages.cpp so code block labels stay identical.
const FENCE_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  bash: "Bash",
  c: "C",
  cc: "C++",
  cpp: "C++",
  cxx: "C++",
  cs: "C#",
  csharp: "C#",
  css: "CSS",
  dockerfile: "Dockerfile",
  go: "Go",
  golang: "Go",
  graphql: "GraphQL",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  js: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  markdown: "Markdown",
  md: "Markdown",
  objc: "Objective-C",
  objectivec: "Objective-C",
  php: "PHP",
  py: "Python",
  python: "Python",
  rb: "Ruby",
  rs: "Rust",
  ruby: "Ruby",
  rust: "Rust",
  scss: "SCSS",
  sh: "Shell",
  shell: "Shell",
  sql: "SQL",
  swift: "Swift",
  toml: "TOML",
  ts: "TypeScript",
  tsx: "TSX",
  typescript: "TypeScript",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
  zsh: "Zsh",
};

/** Selectable fenced code block drawn with native syntax highlighting and a copy/wrap header. */
export function HighlightedCodeBlock(props: {
  readonly code: string;
  readonly fence: string;
  readonly language: string;
  /** False only while the library withholds an unclosed fence (`streamingAnimation`, which T3 never enables, so always true today); highlighting waits for it. */
  readonly complete: boolean;
  readonly scheme: HighlightScheme;
  readonly textStyle: NativeMarkdownTextStyle;
  readonly codeStyle: NonNullable<MarkdownStyle["codeBlock"]>;
  readonly renderPreview?: (code: string) => ReactNode;
}) {
  const { code, codeStyle, textStyle } = props;
  const gt = useGT();
  const [wrapped, setWrapped] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const preview = showPreview && props.complete && props.renderPreview !== undefined;
  const lines = useMarkdownCodeHighlight({
    code,
    language: props.language,
    theme: props.scheme,
    enabled: props.complete,
  });
  const fence = props.fence.toLowerCase();
  const label =
    fence.length === 0
      ? ""
      : (FENCE_DISPLAY_NAMES[fence] ?? fence.charAt(0).toUpperCase() + fence.slice(1));
  const text = (
    <SourceText
      selectable
      selectionColor={Platform.OS === "android" ? textStyle.selectionColor : undefined}
      style={{
        color: codeStyle.color,
        fontFamily: codeStyle.fontFamily,
        fontSize: codeStyle.fontSize,
        lineHeight: codeStyle.lineHeight,
      }}
    >
      {(lines ? withTokenStarts(lines) : undefined)?.flatMap((line, lineIndex) => {
        const tokens = line.map(({ token, start }) => (
          <SourceText key={start} style={token.color ? { color: token.color } : undefined}>
            {token.content}
          </SourceText>
        ));
        return lineIndex > 0 ? ["\n", ...tokens] : tokens;
      }) ?? code}
    </SourceText>
  );
  const content = <View style={{ flexGrow: 1, padding: codeStyle.padding }}>{text}</View>;
  return (
    <CodeBlockFrame
      label={label}
      textStyle={textStyle}
      actions={
        <>
          {props.renderPreview && props.complete ? (
            <CodeBlockHeaderButton
              icon={preview ? "chevron.left.forwardslash.chevron.right" : "eye"}
              label={preview ? gt("Show markdown source") : gt("Show rendered markdown")}
              textStyle={textStyle}
              active={preview}
              onPress={() => setShowPreview((value) => !value)}
            />
          ) : null}
          <CodeBlockHeaderButton
            icon="text.alignleft"
            label={wrapped ? gt("Disable line wrap") : gt("Wrap lines")}
            textStyle={textStyle}
            active={wrapped}
            onPress={() => setWrapped((value) => !value)}
          />
          <CopyTextButton
            accessibilityLabel={gt("Copy code")}
            text={code}
            buttonSize={18}
            iconSize={14}
            tintColor={themeColorWithAlpha(textStyle.codeColor, 0.6)}
            copiedTintColor={textStyle.codeColor}
          />
        </>
      }
    >
      {preview ? (
        <View style={{ padding: codeStyle.padding }}>{props.renderPreview?.(code)}</View>
      ) : wrapped ? (
        content
      ) : (
        <ScrollView
          horizontal
          // As in the thread feed: with the keyboard open, the first long-press still starts text selection.
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ flexGrow: 1 }}
        >
          {content}
        </ScrollView>
      )}
    </CodeBlockFrame>
  );
}
