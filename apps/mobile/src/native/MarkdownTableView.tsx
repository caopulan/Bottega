import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { msg, useGT, useMessages } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { G, Rect, Text as SvgText, TSpan } from "react-native-svg";

import { SymbolView } from "../components/ui/AppSymbol";
import * as Dialog from "../components/ui/Dialog";
import { Menu } from "../components/ui/Menu";
import { m } from "../i18n/messages";
import { useDeadlinePassed } from "../lib/clock";
import { copyTextWithHaptic } from "../lib/copyTextWithHaptic";
import {
  markdownTableToChatText,
  markdownTableToCsv,
  markdownTableToHtml,
  monospaceWidth,
  wrapTableCellText,
  type MarkdownTableData,
} from "../lib/markdownTables";
import { themeColorWithAlpha } from "../lib/mobileTheme";
import { useAppearancePreferences } from "../features/settings/appearance/AppearancePreferencesProvider";
import type { NativeMarkdownTextStyle } from "./SelectableMarkdownText.types";

const ACTIONS = [
  { id: "markdown", title: msg("Copy as Markdown"), image: "doc.text" },
  { id: "csv", title: msg("Copy as CSV"), image: "tablecells" },
  { id: "html", title: msg("Copy as HTML"), image: "chevron.left.forwardslash.chevron.right" },
  { id: "chat", title: msg("Copy for chat apps"), image: "text.bubble" },
  { id: "png", title: msg("Copy as PNG"), image: "photo" },
] as const;

type ActionId = (typeof ACTIONS)[number]["id"];

const COPY_FEEDBACK_DURATION_MS = 1200;
const EXPORT_FONT_SIZE = 14;
const EXPORT_LINE_HEIGHT = 20;
const EXPORT_CELL_PADDING_X = 12;
const EXPORT_CELL_PADDING_Y = 9;
const EXPORT_UNIT_WIDTH = 7.8;
const EXPORT_MIN_COL_WIDTH = 88;
const EXPORT_MAX_COL_WIDTH = 320;

export function MarkdownTableView(props: {
  readonly table: MarkdownTableData;
  readonly textStyle: NativeMarkdownTextStyle;
  readonly renderTable: () => ReactNode;
}) {
  const { table, textStyle } = props;
  const gt = useGT();
  const resolve = useMessages();
  const { themeVariables } = useAppearancePreferences();
  const exportRef = useRef<Svg>(null);
  const capturingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exportRequested, setExportRequested] = useState(false);
  const [copiedAtMs, setCopiedAtMs] = useState<number | null>(null);
  const feedbackEnded = useDeadlinePassed(
    copiedAtMs === null ? null : copiedAtMs + COPY_FEEDBACK_DURATION_MS,
  );
  const copied = copiedAtMs !== null && !feedbackEnded;

  const copy = (id: ActionId) => {
    if (id === "png") {
      setBusy(true);
      setExportRequested(true);
      return;
    }
    copyTextWithHaptic(
      id === "markdown"
        ? table.source
        : id === "csv"
          ? markdownTableToCsv(table)
          : id === "html"
            ? markdownTableToHtml(table)
            : markdownTableToChatText(table),
    );
    setCopiedAtMs(Date.now());
  };

  const columnCount = Math.max(table.alignments.length, ...table.rows.map((row) => row.length));
  const widths = Array.from({ length: columnCount }, (_, column) => {
    const maxUnits = Math.max(
      1,
      ...table.rows.map((row) => monospaceWidth(row[column]?.text ?? "")),
    );
    return Math.min(
      EXPORT_MAX_COL_WIDTH,
      Math.max(
        EXPORT_MIN_COL_WIDTH,
        Math.ceil(maxUnits * EXPORT_UNIT_WIDTH) + EXPORT_CELL_PADDING_X * 2,
      ),
    );
  });
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const wrappedRows = exportRequested
    ? table.rows.map((row, rowIndex) => ({
        key: row.map((cell) => cell.offset).join(":") || `row-${rowIndex}`,
        cells: widths.map((width, column) => {
          const maxUnits = Math.max(
            4,
            Math.floor((width - EXPORT_CELL_PADDING_X * 2) / EXPORT_UNIT_WIDTH),
          );
          const cell = row[column];
          return {
            key: cell ? `${cell.offset}` : `pad-${rowIndex}-${column}`,
            lines: wrapTableCellText(cell?.text ?? "", maxUnits),
          };
        }),
      }))
    : [];
  const rowHeights = wrappedRows.map(
    (row) =>
      Math.max(1, ...row.cells.map((cell) => cell.lines.length)) * EXPORT_LINE_HEIGHT +
      EXPORT_CELL_PADDING_Y * 2,
  );
  const rowTops = rowHeights.reduce<number[]>((tops, height, index) => {
    tops.push(index === 0 ? 0 : tops[index - 1]! + rowHeights[index - 1]!);
    return tops;
  }, []);
  const totalHeight = rowHeights.reduce((sum, height) => sum + height, 0);

  const exportPng = () => {
    if (!exportRequested || capturingRef.current || !exportRef.current) return;
    capturingRef.current = true;
    exportRef.current.toDataURL(async (base64) => {
      const ok = await Clipboard.setImageAsync(base64.replace(/\s/g, ""))
        .then(() => true)
        .catch((error: unknown) => {
          Dialog.alert(
            gt("Could not copy table"),
            errorDisplayMessage(error, m) ?? gt("Please try again."),
          );
          return false;
        });
      capturingRef.current = false;
      setBusy(false);
      setExportRequested(false);
      if (ok) {
        setCopiedAtMs(Date.now());
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    });
  };

  const copyLabel = busy ? gt("Copying table…") : copied ? gt("Copied") : gt("Copy table");
  const iconTint = copied ? textStyle.strongColor : themeColorWithAlpha(textStyle.color, 0.55);

  return (
    <View style={styles.container}>
      {props.renderTable()}
      <View style={styles.footer}>
        <Menu
          accessibilityLabel={copyLabel}
          actions={ACTIONS.map((action) => ({
            ...action,
            title: resolve(action.title),
            attributes: { disabled: busy },
          }))}
          onPressAction={({ nativeEvent }) => copy(nativeEvent.event as ActionId)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copyLabel}
            hitSlop={10}
            style={({ pressed }) => [styles.copyButton, pressed && styles.copyButtonPressed]}
            onPress={() => undefined}
          >
            <SymbolView
              name={
                copied
                  ? { ios: "checkmark", android: "check" }
                  : { ios: "doc.on.doc", android: "content_copy" }
              }
              size={13}
              tintColor={iconTint}
              type="monochrome"
            />
          </Pressable>
        </Menu>
      </View>
      {exportRequested && totalWidth > 0 && totalHeight > 0 ? (
        <Svg
          ref={exportRef}
          width={totalWidth}
          height={totalHeight}
          viewBox={`0 0 ${totalWidth} ${totalHeight}`}
          onLayout={exportPng}
          style={styles.exportSvg}
        >
          <Rect
            x={0}
            y={0}
            width={totalWidth}
            height={totalHeight}
            fill={themeVariables["--color-screen"]}
          />
          {wrappedRows.map((row, rowIndex) => {
            const top = rowTops[rowIndex] ?? 0;
            const rowHeight =
              rowHeights[rowIndex] ?? EXPORT_LINE_HEIGHT + EXPORT_CELL_PADDING_Y * 2;
            let x = 0;
            return (
              <G key={row.key}>
                {rowIndex === 0 ? (
                  <Rect
                    x={0}
                    y={top}
                    width={totalWidth}
                    height={rowHeight}
                    fill={textStyle.codeBlockBackgroundColor}
                  />
                ) : null}
                {row.cells.map((cell, columnIndex) => {
                  const left = x;
                  const width = widths[columnIndex] ?? EXPORT_MIN_COL_WIDTH;
                  const align = table.alignments[columnIndex] ?? "left";
                  const textX =
                    align === "right"
                      ? left + width - EXPORT_CELL_PADDING_X
                      : align === "center"
                        ? left + width / 2
                        : left + EXPORT_CELL_PADDING_X;
                  const textAnchor =
                    align === "right" ? "end" : align === "center" ? "middle" : "start";
                  x += width;
                  return (
                    <G key={cell.key}>
                      <Rect
                        x={left}
                        y={top}
                        width={width}
                        height={rowHeight}
                        fill="transparent"
                        stroke={textStyle.dividerColor}
                        strokeWidth={1}
                      />
                      <SvgText
                        x={textX}
                        y={top + EXPORT_CELL_PADDING_Y + EXPORT_FONT_SIZE}
                        textAnchor={textAnchor}
                        fill={rowIndex === 0 ? textStyle.strongColor : textStyle.color}
                        fontSize={EXPORT_FONT_SIZE}
                        fontFamily={
                          rowIndex === 0 ? textStyle.boldFontFamily : textStyle.fontFamily
                        }
                      >
                        {cell.lines.map((line, lineIndex) => (
                          <TSpan
                            // oxlint-disable-next-line react/no-array-index-key -- Wrapped SVG lines have no identity besides line position.
                            key={lineIndex}
                            x={textX}
                            dy={lineIndex === 0 ? 0 : EXPORT_LINE_HEIGHT}
                          >
                            {line}
                          </TSpan>
                        ))}
                      </SvgText>
                    </G>
                  );
                })}
              </G>
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 8,
    marginBottom: 6,
  },
  footer: {
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
  },
  copyButton: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
  },
  copyButtonPressed: {
    opacity: 0.52,
  },
  exportSvg: {
    position: "absolute",
    opacity: 0,
  },
});
