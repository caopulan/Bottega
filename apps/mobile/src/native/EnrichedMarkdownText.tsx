import { decodeComposerContextFragment } from "@renaissancemind/shared/composerContextClipboard";
import { parseBotLinkHref } from "@renaissancemind/shared/botLinks";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";
import { ConversationLinkCard } from "./ConversationLinkCard";
import {
  collectComposerContextReferences,
  formatComposerContextHref,
  formatComposerContextReference,
  parseComposerContextHref,
} from "@renaissancemind/shared/composerContextReferences";
import {
  markdownForNativeRendering,
  markdownReferenceDefinitions,
  markdownWithFileEmbeds,
  markdownForNativeParsing,
  markdownWithInlineFileLinks,
  markdownWithTableBreaks,
  markdownWithTextDirection,
  withReferenceDefinitions,
} from "../lib/markdownDocument";
import { useGT } from "gt-react-native";
import { isValidElement, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Platform, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  EnrichedMarkdownText,
  type AccessibilityLabels,
  type MarkdownCodeBlock,
  type MarkdownImageBlock,
  type MarkdownLinkBlock,
  type MarkdownLinkOccurrence,
  type MarkdownStyle,
  type SelectionCopyEvent,
  type TextSelectionMenuConfig,
} from "react-native-enriched-markdown";
import { codeFenceRenderer } from "./codeBlockMarkdown";
import { maskMarkdownFrontmatter } from "@renaissancemind/shared/markdownFrontmatter";
import { HighlightedCodeBlock } from "./HighlightedCodeBlock";
import { MarkdownTableView } from "./MarkdownTableView";
import { splitMarkdownTables } from "../lib/markdownTables";
import { MermaidCodeBlock } from "./MermaidCodeBlock";
import type {
  MarkdownFileContextMenu,
  SelectableMarkdownTextProps,
} from "./SelectableMarkdownText.types";

import { useAppearancePreferences } from "../features/settings/appearance/AppearancePreferencesProvider";
import { Menu } from "../components/ui/Menu";
import { useEnrichedLinkVariants } from "./useEnrichedLinkVariants";
import { useRetryingImageSource } from "./useRetryingImageSource";
import * as Dialog from "../components/ui/Dialog";
import { attachComposerContextClipboard } from "../lib/composerContextClipboard";
import { notifyClipboardWriteStart } from "../lib/clipboardWriteObserver";
import { writeCopiedSelectionComposerContext } from "./selectionCopyComposerContext";
import { copyTextWithHaptic } from "../lib/copyTextWithHaptic";
import type { HighlightScheme } from "../lib/highlights";
import {
  ENRICHED_INLINE_FILE_LINK_REGEX,
  enrichedTextLinkRegex,
  enrichedModelDetails,
  enrichedModelReference,
  enrichedLinkVariantPattern,
} from "../lib/enrichedLinkPresentation";

function enrichedStyle(
  style: SelectableMarkdownTextProps["textStyle"],
  dark: boolean,
  fontScale: number,
): MarkdownStyle {
  const monospace = Platform.OS === "ios" ? "Menlo" : "monospace";
  // Android only bolds fallback glyphs when the bold family is asked for at a bold weight (app.config.ts).
  const boldFontWeight = Platform.OS === "android" ? "bold" : undefined;
  // Keep the radius modest: iOS clips square table-cell borders without stroking the corner arcs.
  const block = {
    marginTop: 4,
    marginBottom: 12,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: style.dividerColor,
  };
  const body = {
    color: style.color,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    marginTop: 0,
    marginBottom: 8,
  };
  const heading = (level: number) => {
    const fontSize = style.headingFontSizes?.[level - 1] ?? style.fontSize * (1.6 - level * 0.1);
    return {
      ...body,
      color: style.strongColor,
      fontFamily: style.headingFontFamily,
      fontWeight: boldFontWeight,
      fontSize,
      lineHeight: fontSize * 1.35,
      marginTop: 8,
    };
  };
  return {
    paragraph: body,
    math: {
      fontSize: style.fontSize,
      color: style.color,
      backgroundColor: "transparent",
      padding: 8,
      marginTop: 4,
      marginBottom: 12,
    },
    inlineMath: { color: style.color },
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    h6: heading(6),
    strong: {
      color: style.strongColor,
      fontFamily: style.boldFontFamily,
      fontWeight: boldFontWeight ?? "normal",
    },
    link: { color: style.linkColor, underline: false },
    code: {
      fontFamily: monospace,
      color: style.inlineCodeColor,
      backgroundColor: "transparent",
      borderColor: "transparent",
      fontSize: style.fontSize * 0.9,
    },
    codeBlock: {
      ...body,
      color: style.codeColor,
      backgroundColor: style.codeBlockBackgroundColor,
      fontFamily: monospace,
      fontSize: style.fontSize * 0.9,
      ...block,
      padding: 12,
      syntaxColors: dark
        ? {
            keyword: "#ff7b72",
            string: "#a5d6ff",
            number: "#79c0ff",
            constant: "#79c0ff",
            comment: "#8b949e",
            function: "#d2a8ff",
            type: "#ffa657",
            property: "#79c0ff",
            tag: "#7ee787",
            attribute: "#79c0ff",
          }
        : {
            keyword: "#cf222e",
            string: "#0a3069",
            number: "#0550ae",
            constant: "#0550ae",
            comment: "#6e7781",
            function: "#8250df",
            type: "#953800",
            property: "#0550ae",
            tag: "#116329",
            attribute: "#0550ae",
          },
    },
    blockquote: {
      ...body,
      color: style.mutedColor,
      backgroundColor: "transparent",
      borderColor: style.quoteMarkerColor,
      borderWidth: 2,
      gapWidth: 12,
    },
    list: {
      ...body,
      bulletColor: style.mutedColor,
      markerColor: style.mutedColor,
      // The bullet is centred on the gap's edge and scales with the system text size; the gap must too.
      gapWidth: 12 * fontScale,
    },
    thematicBreak: { color: style.dividerColor, height: 1, marginTop: 8, marginBottom: 8 },
    table: {
      ...body,
      ...block,
      headerFontFamily: style.boldFontFamily,
      headerTextColor: style.strongColor,
      headerBackgroundColor: style.codeBlockBackgroundColor,
      rowEvenBackgroundColor: "transparent",
      rowOddBackgroundColor: "transparent",
      cellPaddingHorizontal: 10,
      cellPaddingVertical: 7,
    },
    taskList: {
      checkedColor: style.linkColor,
      checkedTextColor: style.color,
      borderColor: style.mutedColor,
      checkedStrikethrough: false,
    },
  };
}

/**
 * Diagram and math fences, as web draws them, and code enriched-markdown cannot colour.
 * Diagrams and math stay native until the library reports them complete; fallback code keeps one block throughout.
 */
function codeBlockElement(
  block: MarkdownCodeBlock,
  textStyle: SelectableMarkdownTextProps["textStyle"],
  markdownStyle: MarkdownStyle,
  mathRenderingEnabled: boolean,
  scheme: HighlightScheme,
  accessibilityLabels: AccessibilityLabels,
  selectionMenuConfig: TextSelectionMenuConfig,
  renderMarkdownPreview: (code: string) => ReactElement,
): ReactElement | undefined {
  const renderer = codeFenceRenderer(block.language, mathRenderingEnabled);
  if (renderer.kind === "mermaid") {
    return block.isComplete ? (
      <MermaidCodeBlock code={block.code} textStyle={textStyle} />
    ) : undefined;
  }
  if (renderer.kind === "math") {
    return block.isComplete ? (
      <EnrichedMarkdownText
        // A blank line would end the paragraph, and so the math, early.
        markdown={`$$\n${block.code.replace(/\n\s*\n/g, "\n").trim()}\n$$`}
        markdownStyle={markdownStyle}
        md4cFlags={{ latexMath: true }}
        containerStyle={{ flexShrink: 1, minWidth: 0 }}
        flavor="github"
        selectable
        enableBlockContextMenu={false}
        selectionColor={textStyle.selectionColor}
        selectionHandleColor={textStyle.selectionHandleColor}
        onSelectionCopy={notifyClipboardWriteStart}
        accessibilityLabels={accessibilityLabels}
        selectionMenuConfig={selectionMenuConfig}
      />
    ) : undefined;
  }
  if (renderer.kind === "highlight" && markdownStyle.codeBlock) {
    return (
      <HighlightedCodeBlock
        code={block.code}
        fence={block.language}
        language={renderer.language}
        complete={block.isComplete}
        scheme={scheme}
        textStyle={textStyle}
        codeStyle={markdownStyle.codeBlock}
        {...(/^(?:markdown|md)$/i.test(block.language)
          ? { renderPreview: renderMarkdownPreview }
          : {})}
      />
    );
  }
  return undefined;
}

function conversationLinkElement(
  block: MarkdownLinkBlock,
  fragment: ReturnType<typeof decodeComposerContextFragment>,
  onPress: (href: string) => void,
  menuFor: (href: string) => MarkdownFileContextMenu,
  onAction: (href: string, id: string) => void,
) {
  const bot = parseBotLinkHref(block.url);
  const thread = parseThreadLinkHref(block.url);
  const context = parseComposerContextHref(block.url);
  const record =
    context?.kind === "thread"
      ? fragment?.records.find((entry) => entry.contextId === context.contextId)
      : undefined;
  const ref = record?.kind === "thread" && "threadId" in record ? record : thread;
  const target = bot ?? (ref && { view: "thread" as const, environmentId: ref.environmentId });
  if (!target) return undefined;
  return (
    <ConversationLinkCard
      target={target}
      legacy={block.url.includes("/bots?")}
      label={block.label === block.url ? "" : block.label}
      onPress={() => onPress(block.url)}
      menu={menuFor(block.url)}
      onAction={(id) => onAction(block.url, id)}
    />
  );
}

export function MobileEnrichedMarkdownText(props: SelectableMarkdownTextProps) {
  const { renderImage, resolveImageSource, fileEmbedLabel } = props;
  const gt = useGT();
  const { themeAppearance, mathRenderingEnabled } = useAppearancePreferences();
  // The library fills in {n}, {content} and {speech} itself when VoiceOver or TalkBack speaks.
  const accessibilityLabels = useMemo<AccessibilityLabels>(
    () => ({
      list: {
        bulletPoint: gt("Bullet point"),
        nestedBulletPoint: gt("Nested bullet point"),
        orderedItem: gt("List item {n}", { n: "{n}" }),
        nestedOrderedItem: gt("Nested list item {n}", { n: "{n}" }),
      },
      blockquote: { quote: gt("Blockquote"), nestedQuote: gt("Nested blockquote") },
      table: { row: gt("Row {n}: {content}", { n: "{n}", content: "{content}" }) },
      math: { equation: gt("Math: {speech}", { speech: "{speech}" }) },
      codeBlock: { wrap: gt("Wrap lines"), unwrap: gt("Disable line wrap") },
      rotor: {
        headings: gt("Headings", { $context: "screen reader rotor category" }),
        links: gt("Links", { $context: "screen reader rotor category" }),
        images: gt("Images", { $context: "screen reader rotor category" }),
      },
    }),
    [gt],
  );
  // The library's built-in selection menu items default to English labels.
  const selectionMenuConfig = useMemo<TextSelectionMenuConfig>(
    () => ({
      copy: { label: gt("Copy", { $context: "verb" }) },
      copyAsMarkdown: { label: gt("Copy as Markdown") },
      copyImageUrl: {
        label: gt("Copy Image URL"),
        pluralLabels: { other: gt("Copy {count} Image URLs", { count: "{count}" }) },
      },
    }),
    [gt],
  );
  const { markdown, fileHrefs } = useMemo(() => {
    if (!fileEmbedLabel) {
      return {
        markdown: markdownWithTextDirection(
          markdownForNativeRendering(props.markdown, ENRICHED_INLINE_FILE_LINK_REGEX),
        ),
        fileHrefs: new Set<string>(),
      };
    }
    const content = markdownWithInlineFileLinks(
      markdownForNativeParsing(props.markdown),
      ENRICHED_INLINE_FILE_LINK_REGEX,
    );
    const files = markdownWithFileEmbeds(content, fileEmbedLabel);
    return {
      ...files,
      markdown: markdownWithTextDirection(markdownWithTableBreaks(files.markdown)),
    };
  }, [props.markdown, fileEmbedLabel]);
  const segments = useMemo(() => splitMarkdownTables(markdown), [markdown]);
  const referenceDefinitions = useMemo(
    () => (segments.length > 1 ? markdownReferenceDefinitions(markdown) : []),
    [segments.length, markdown],
  );
  const [parsedLinksBySegment, setParsedLinksBySegment] = useState<
    Readonly<Record<string, ReadonlyArray<string>>>
  >({});
  const updateSegmentLinks = (segmentKey: string, links: MarkdownLinkOccurrence[]) => {
    const urls = [...new Set(links.map((link) => link.url))];
    setParsedLinksBySegment((previous) => {
      const existing = previous[segmentKey];
      if (
        existing !== undefined &&
        existing.length === urls.length &&
        existing.every((url, index) => url === urls[index])
      ) {
        return previous;
      }
      return { ...previous, [segmentKey]: urls };
    });
  };
  const parsedLinkUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const segment of segments) {
      const key = `${segment.kind}:${segment.start}`;
      for (const url of parsedLinksBySegment[key] ?? []) urls.add(url);
    }
    return [...urls];
  }, [segments, parsedLinksBySegment]);
  const textLinkRegex = useMemo(
    () => enrichedTextLinkRegex(props.skills, props.models),
    [props.skills, props.models],
  );
  // Recognized text links are added as the text is drawn, so
  // onLinksChange never reports them. Joined so a streaming tick keeps the value.
  const textLinkKey = useMemo(
    () =>
      textLinkRegex
        ? [...new Set(markdown.match(new RegExp(textLinkRegex.source, "gu")) ?? [])].join("\n")
        : "",
    [markdown, textLinkRegex],
  );
  const linkUrls = textLinkKey
    ? [...new Set([...parsedLinkUrls, ...textLinkKey.split("\n")])]
    : parsedLinkUrls;
  const { linkVariants, linkPillContent } = useEnrichedLinkVariants(linkUrls, props, fileHrefs);
  const linkRecognition = useMemo(() => ({ text: textLinkRegex ?? undefined }), [textLinkRegex]);
  const [activeMenu, setActiveMenu] = useState<{
    url: string;
    menu: NonNullable<ReturnType<NonNullable<typeof props.fileContextMenu>>>;
  } | null>(null);
  const { fileContextMenu, onFileContextMenuAction } = props;
  const onLinkPress = (url: string) => {
    const model = enrichedModelReference(url, props.models);
    if (model) {
      Dialog.alert(model.label, enrichedModelDetails(model));
      return;
    }
    (fileHrefs.has(url) ? (props.onImagePress ?? props.onLinkPress) : props.onLinkPress)?.(url);
  };
  const modelContextMenu = (url: string) => {
    const model = enrichedModelReference(url, props.models);
    return model
      ? {
          title: model.label,
          actions: [
            { id: "enriched-copy-link", title: gt("Copy model reference") },
            { id: "enriched-share-link", title: gt("Share model reference") },
          ],
        }
      : undefined;
  };
  const performMenuAction = (url: string, actionId: string) => {
    if (actionId === "enriched-open-link") onLinkPress(url);
    else if (actionId === "enriched-copy-link") copyTextWithHaptic(url);
    else if (actionId === "enriched-share-link") void Share.share({ message: url });
    else onFileContextMenuAction?.(url, actionId);
  };
  const linkMenu = (url: string) =>
    modelContextMenu(url) ??
    fileContextMenu?.(url) ?? {
      title: url,
      actions: [
        { id: "enriched-open-link", title: gt("Open link") },
        { id: "enriched-copy-link", title: gt("Copy link") },
        { id: "enriched-share-link", title: gt("Share link") },
      ],
    };
  const linkContextMenuItems =
    Platform.OS === "ios" && (fileContextMenu || props.onLinkPress || props.onImagePress)
      ? Object.fromEntries(
          linkUrls.map((url) => {
            const menu = linkMenu(url);
            return [
              enrichedLinkVariantPattern(url),
              menu.actions.map((action) => ({
                text: action.title,
                disabled: "disabled" in action && action.disabled,
                onPress: () => performMenuAction(url, action.id),
              })),
            ];
          }),
        )
      : undefined;
  const fragment = useMemo(
    () => decodeComposerContextFragment(props.contextClipboardFragment),
    [props.contextClipboardFragment],
  );
  const selectionClipboard = useMemo(() => {
    if (!fragment) return undefined;
    const references = collectComposerContextReferences(props.markdown);
    const linkTextByUrl = Object.fromEntries(
      references.flatMap((reference) => {
        const record = fragment.records.find((entry) => entry.contextId === reference.contextId);
        return record
          ? [
              [
                formatComposerContextHref(reference.kind, reference.contextId),
                formatComposerContextReference({ ...reference, label: record.label }),
              ],
            ]
          : [];
      }),
    );
    return {
      linkTextByUrl,
      htmlAttributes: {
        "data-t3-context-fragment": encodeURIComponent(props.contextClipboardFragment!),
      },
      mimeTypes: { "app.bottega.context-fragment": props.contextClipboardFragment! },
    };
  }, [fragment, props.contextClipboardFragment, props.markdown]);
  const onSelectionCopy = (event: SelectionCopyEvent) => {
    notifyClipboardWriteStart();
    if (fragment) {
      writeCopiedSelectionComposerContext(event, fragment, attachComposerContextClipboard);
    }
  };
  const { fontScale } = useWindowDimensions();
  const baseMarkdownStyle = useMemo(() => {
    const style = enrichedStyle(props.textStyle, themeAppearance === "dark", fontScale);
    return {
      ...style,
      paragraph: props.textAlign
        ? { ...style.paragraph, textAlign: props.textAlign }
        : style.paragraph,
    };
  }, [props.textStyle, props.textAlign, themeAppearance, fontScale]);
  // Link variants change as a message streams. The code renderer reads only the base style, so
  // it stays the same function and the library keeps its rendered blocks.
  const markdownStyle = useMemo(
    () => ({ ...baseMarkdownStyle, linkVariants }),
    [baseMarkdownStyle, linkVariants],
  );
  const tableMarkdownStyle = useMemo(
    () => ({
      ...markdownStyle,
      table: { ...markdownStyle.table, marginTop: 0, marginBottom: 0 },
    }),
    [markdownStyle],
  );
  const renderers = {
    link: props.onLinkPress
      ? (block: MarkdownLinkBlock) =>
          conversationLinkElement(block, fragment, onLinkPress, linkMenu, performMenuAction)
      : undefined,
    image: renderImage
      ? (block: MarkdownImageBlock) => {
          const element = renderImage({
            href: block.url,
            alt: block.altText || null,
            title: block.title || null,
          });
          return isValidElement(element) ? element : undefined;
        }
      : undefined,
    code: (block: MarkdownCodeBlock) =>
      codeBlockElement(
        block,
        props.textStyle,
        baseMarkdownStyle,
        mathRenderingEnabled,
        themeAppearance,
        accessibilityLabels,
        selectionMenuConfig,
        (code) => (
          <MobileEnrichedMarkdownText
            {...props}
            markdown={maskMarkdownFrontmatter(code)}
            marginTop={undefined}
            marginBottom={undefined}
            textAlign={undefined}
          />
        ),
      ),
  };
  const resolveNativeImageSource = useRetryingImageSource(resolveImageSource);
  const renderMarkdown = (openAndroidMenu?: () => void) => {
    const onLinkLongPress =
      Platform.OS === "android" && props.fileContextMenu
        ? ({ url }: { url: string }) => {
            const menu = modelContextMenu(url) ??
              props.fileContextMenu?.(url) ?? {
                title: url,
                actions: [
                  { id: "enriched-open-link", title: gt("Open link") },
                  { id: "enriched-copy-link", title: gt("Copy link") },
                ],
              };
            setActiveMenu({ url, menu });
            openAndroidMenu?.();
          }
        : undefined;

    const renderNativeSegment = (
      segmentKey: string,
      segmentMarkdown: string,
      style: MarkdownStyle,
      taskListOffset = 0,
    ) => (
      <EnrichedMarkdownText
        key={segmentKey}
        markdown={withReferenceDefinitions(segmentMarkdown, referenceDefinitions)}
        markdownStyle={style}
        writingDirection={props.writingDirection}
        onLinksChange={(links) => updateSegmentLinks(segmentKey, links)}
        renderers={renderers}
        resolveImageSource={resolveNativeImageSource}
        onImagePress={
          props.onImagePress || props.onLinkPress
            ? ({ url }) => (props.onImagePress ?? props.onLinkPress)?.(url)
            : undefined
        }
        linkRecognition={linkRecognition}
        containerStyle={{ flexShrink: 1, minWidth: 0 }}
        flavor="github"
        selectable
        enableBlockContextMenu={false}
        contextMenuItems={
          props.onCiteText
            ? [
                {
                  text: gt("Cite", { $context: "verb, quote selected text" }),
                  icon: "quote.bubble",
                  onPress: ({ text }) => props.onCiteText?.(text),
                },
              ]
            : undefined
        }
        selectionClipboard={selectionClipboard}
        onCopyPress={notifyClipboardWriteStart}
        onSelectionCopy={onSelectionCopy}
        selectionMenuConfig={selectionMenuConfig}
        selectionColor={props.textStyle.selectionColor}
        selectionHandleColor={props.textStyle.selectionHandleColor}
        md4cFlags={{
          latexMath: mathRenderingEnabled,
          hardSoftBreaks: props.preserveSoftBreaks ?? false,
          admonitions: true,
          preserveWindowsPaths: true,
        }}
        enableTaskListItemToggle={props.onTaskListItemPress !== undefined}
        onTaskListItemPress={
          props.onTaskListItemPress
            ? (event) =>
                props.onTaskListItemPress?.({
                  ...event,
                  index: event.index + taskListOffset,
                })
            : undefined
        }
        enableCodeBlockWrapToggle
        spoilerOverlay="solid"
        onLinkPress={
          props.onLinkPress || props.onImagePress ? ({ url }) => onLinkPress(url) : undefined
        }
        onLinkLongPress={onLinkLongPress}
        linkContextMenuItems={linkContextMenuItems}
        linkPillContent={linkPillContent}
        accessibilityLabels={accessibilityLabels}
      />
    );

    return (
      <View
        style={{
          flexShrink: 1,
          minWidth: 0,
          marginTop: props.marginTop,
          marginBottom: props.marginBottom,
        }}
      >
        {segments.map((segment) =>
          segment.kind === "table" ? (
            <MarkdownTableView
              key={`table:${segment.start}`}
              table={segment.table}
              textStyle={props.textStyle}
              renderTable={() =>
                renderNativeSegment(
                  `table:${segment.start}`,
                  segment.table.source,
                  tableMarkdownStyle,
                )
              }
            />
          ) : (
            renderNativeSegment(
              `markdown:${segment.start}`,
              segment.markdown,
              markdownStyle,
              segment.taskListOffset,
            )
          ),
        )}
      </View>
    );
  };

  return Platform.OS === "android" && props.fileContextMenu ? (
    <Menu
      shouldOpenOnLongPress
      title={activeMenu?.menu.title}
      actions={
        activeMenu?.menu.actions.map((action) => ({
          id: action.id,
          title: action.title,
          attributes: { disabled: action.disabled },
        })) ?? []
      }
      onPressAction={({ nativeEvent }) => {
        if (activeMenu) performMenuAction(activeMenu.url, nativeEvent.event);
      }}
      style={{ flexShrink: 1, minWidth: 0 }}
    >
      <MarkdownMenuAnchor renderMarkdown={renderMarkdown} />
    </Menu>
  ) : (
    renderMarkdown()
  );
}

function MarkdownMenuAnchor(props: {
  readonly renderMarkdown: (openMenu?: () => void) => ReactNode;
  readonly onLongPress?: () => void;
}) {
  return props.renderMarkdown(props.onLongPress);
}
