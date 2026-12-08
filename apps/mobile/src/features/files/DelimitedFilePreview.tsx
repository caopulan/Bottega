/* oxlint-disable react/no-array-index-key -- Captured table cells have stable positions and may contain identical values. */
import { useGT } from "gt-react-native";
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import type { parseDelimitedPreview } from "@renaissancemind/shared/delimitedPreview";
import { AppText as Text } from "../../components/ui/AppText";
import { FilePreviewNotice } from "./FilePreviewFeedback";
import { createFilePreviewPositionMemory } from "./filePreviewPositions";

const savedPositions = createFilePreviewPositionMemory<{
  readonly x: number;
  readonly y: number;
}>();

export function DelimitedFilePreview(props: {
  readonly table: ReturnType<typeof parseDelimitedPreview>;
  readonly positionKey?: string;
}) {
  const gt = useGT();
  const saved = savedPositions.get(props.positionKey ?? null) ?? { x: 0, y: 0 };
  const offset = useRef(saved);
  const save = (x: number, y: number) => {
    offset.current = { x, y };
    savedPositions.set(props.positionKey ?? null, { x, y });
  };
  return (
    <ScrollView
      className="flex-1"
      contentOffset={saved}
      onScroll={(event) => save(offset.current.x, event.nativeEvent.contentOffset.y)}
    >
      {props.table.truncated ? (
        <FilePreviewNotice>
          {gt("Table limited to the first 100 rows and 30 columns. Source shows the rest.")}
        </FilePreviewNotice>
      ) : null}
      <ScrollView
        horizontal
        contentOffset={saved}
        onScroll={(event) => save(event.nativeEvent.contentOffset.x, offset.current.y)}
      >
        <View>
          {props.table.rows.map((row, rowIndex) => (
            <View key={rowIndex} className={rowIndex === 0 ? "flex-row bg-subtle" : "flex-row"}>
              {row.map((cell, columnIndex) => (
                <View key={columnIndex} className="w-48 border-r border-b border-border px-3 py-2">
                  <Text
                    selectable
                    className={
                      rowIndex === 0
                        ? "text-sm font-t3-semibold text-foreground"
                        : "text-sm text-foreground"
                    }
                  >
                    {cell}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </ScrollView>
  );
}
