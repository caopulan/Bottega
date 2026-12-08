import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { msg, useGT, useMessages } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import Svg, { G, Rect, Text as SvgText } from "react-native-svg";

import { AppText as Text } from "../components/ui/AppText";
import { Menu } from "../components/ui/Menu";
import * as Dialog from "../components/ui/Dialog";
import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { m } from "../i18n/messages";
import {
  markdownTableToChatText,
  markdownTableToCsv,
  markdownTableToHtml,
  type MarkdownTableData,
} from "../lib/markdownTables";
import { copyTextWithHaptic } from "../lib/copyTextWithHaptic";
import { CodeBlockFrame, CodeBlockHeaderButton } from "./CodeBlockFrame";
import type { NativeMarkdownTextStyle } from "./SelectableMarkdownText.types";

const ACTIONS = [
  { id: "markdown", title: msg("Copy as Markdown"), image: "doc.text" },
  { id: "csv", title: msg("Copy as CSV"), image: "tablecells" },
  { id: "html", title: msg("Copy as HTML"), image: "chevron.left.forwardslash.chevron.right" },
  { id: "chat", title: msg("Copy for chat apps"), image: "text.bubble" },
  { id: "png", title: msg("Copy as PNG"), image: "photo" },
] as const;

type ActionId = (typeof ACTIONS)[number]["id"];

export function MarkdownTableView(props: {
  readonly table: MarkdownTableData;
  readonly textStyle: NativeMarkdownTextStyle;
  readonly renderCell: (markdown: string) => ReactNode;
}) {
  const { table, textStyle } = props;
  const gt = useGT();
  const resolve = useMessages();
  const exportRef = useRef<Svg>(null);
  const capturingRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [exportRequested, setExportRequested] = useState(false);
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
  };
  const widths = table.alignments.map((_, column) =>
    Math.min(
      280,
      Math.max(96, ...table.rows.map((row) => (row[column]?.text.length ?? 0) * 8 + 28)),
    ),
  );
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const rowHeight = 42;
  const totalHeight = table.rows.length * rowHeight;
  const exportPng = () => {
    if (!exportRequested || capturingRef.current || !exportRef.current) return;
    capturingRef.current = true;
    exportRef.current.toDataURL(async (base64) => {
      const copied = await Clipboard.setImageAsync(base64.replace(/\s/g, ""))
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
      if (copied)
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    });
  };
  return (
    <CodeBlockFrame
      label={gt("Table")}
      textStyle={textStyle}
      actions={
        <Menu
          actions={ACTIONS.map((action) => ({
            ...action,
            title: resolve(action.title),
            attributes: { disabled: busy },
          }))}
          onPressAction={({ nativeEvent }) => copy(nativeEvent.event as ActionId)}
        >
          <CodeBlockHeaderButton
            icon="doc.on.doc"
            label={busy ? gt("Copying table…") : gt("Copy table")}
            textStyle={textStyle}
            onPress={() => undefined}
          />
        </Menu>
      }
    >
      <Menu
        shouldOpenOnLongPress
        actions={ACTIONS.map((action) => ({
          ...action,
          title: resolve(action.title),
          attributes: { disabled: busy },
        }))}
        onPressAction={({ nativeEvent }) => copy(nativeEvent.event as ActionId)}
      >
        <ScrollView horizontal keyboardShouldPersistTaps="always">
          <View>
            {table.rows.map((row, rowIndex) => (
              <View
                key={row.map((cell) => cell.offset).join(":")}
                style={{
                  flexDirection: "row",
                  backgroundColor: rowIndex === 0 ? textStyle.codeBlockBackgroundColor : undefined,
                }}
              >
                {row.map((cell) => (
                  <View
                    key={cell.offset}
                    style={{
                      minWidth: 128,
                      maxWidth: 320,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRightWidth: 1,
                      borderBottomWidth: 1,
                      borderColor: textStyle.dividerColor,
                    }}
                  >
                    {rowIndex === 0 ? (
                      <Text className="text-sm font-t3-semibold text-foreground">{cell.text}</Text>
                    ) : (
                      props.renderCell(cell.markdown)
                    )}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </Menu>
      {exportRequested ? (
        <Svg
          ref={exportRef}
          width={totalWidth}
          height={totalHeight}
          viewBox={`0 0 ${totalWidth} ${totalHeight}`}
          onLayout={exportPng}
          style={{ position: "absolute", opacity: 0 }}
        >
          <Rect
            x={0}
            y={0}
            width={totalWidth}
            height={totalHeight}
            fill={textStyle.codeBlockBackgroundColor}
          />
          {table.rows.map((row, rowIndex) => {
            let x = 0;
            return (
              <G key={row.map((cell) => cell.offset).join(":")}>
                {rowIndex === 0 ? (
                  <Rect
                    x={0}
                    y={0}
                    width={totalWidth}
                    height={rowHeight}
                    fill={textStyle.codeBlockBackgroundColor}
                  />
                ) : null}
                {row.map((cell, columnIndex) => {
                  const left = x;
                  const width = widths[columnIndex] ?? 96;
                  x += width;
                  return (
                    <G key={cell.offset}>
                      <Rect
                        x={left}
                        y={rowIndex * rowHeight}
                        width={width}
                        height={rowHeight}
                        fill={rowIndex === 0 ? textStyle.codeBlockBackgroundColor : "transparent"}
                        stroke={textStyle.dividerColor}
                        strokeWidth={1}
                      />
                      <SvgText
                        x={left + 10}
                        y={rowIndex * rowHeight + 27}
                        fill={rowIndex === 0 ? textStyle.strongColor : textStyle.color}
                        fontSize={14}
                        fontFamily={
                          rowIndex === 0 ? textStyle.boldFontFamily : textStyle.fontFamily
                        }
                      >
                        {cell.text.length > 36 ? `${cell.text.slice(0, 35)}…` : cell.text}
                      </SvgText>
                    </G>
                  );
                })}
              </G>
            );
          })}
        </Svg>
      ) : null}
    </CodeBlockFrame>
  );
}
