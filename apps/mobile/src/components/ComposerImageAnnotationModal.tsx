import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "@renaissancemind/contracts";
import { msg, useGT } from "gt-react-native";
import { useEffectEvent, useRef, useState } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  View,
  type GestureResponderEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { m } from "../i18n/messages";
import {
  createAnnotatedComposerImageAttachment,
  type DraftComposerImageAttachment,
} from "../lib/composerImages";
import type { NativeAnnotationPoint, NativeAnnotationStroke } from "../lib/nativeControls";
import { uuidv4 } from "../lib/uuid";
import * as Dialog from "./ui/Dialog";
import { AppText as Text } from "./ui/AppText";
import { ControlPill } from "./ui/ControlPill";
import { SheetHeader } from "./ui/SheetHeader";

const COLORS = ["#FF3B30", "#FF9500", "#FFD60A", "#34C759", "#007AFF", "#AF52DE", "#FFFFFF"];
const WIDTHS = [0.003, 0.006, 0.012] as const;

function pathData(points: ReadonlyArray<NativeAnnotationPoint>) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
}

function annotationPoint(
  layout: { readonly width: number; readonly height: number },
  x: number,
  y: number,
): NativeAnnotationPoint {
  return {
    x: Math.max(0, Math.min(1, x / layout.width)),
    y: Math.max(0, Math.min(1, y / layout.height)),
  };
}

export function ComposerImageAnnotationModal(props: {
  readonly attachment: DraftComposerImageAttachment;
  readonly onSave: (attachment: DraftComposerImageAttachment) => boolean;
  readonly onRequestClose: () => void;
}) {
  const gt = useGT();
  const [strokes, setStrokes] = useState<ReadonlyArray<NativeAnnotationStroke>>([]);
  const [redoStrokes, setRedoStrokes] = useState<ReadonlyArray<NativeAnnotationStroke>>([]);
  const [current, setCurrent] = useState<NativeAnnotationStroke | null>(null);
  const [color, setColor] = useState(COLORS[0]!);
  const [strokeWidth, setStrokeWidth] = useState<number>(WIDTHS[1]);
  const [display, setDisplay] = useState({ width: 1, height: 1 });
  const [aspectRatio, setAspectRatio] = useState(1);
  const [saving, setSaving] = useState(false);
  const currentRef = useRef<NativeAnnotationStroke | null>(null);
  const layoutRef = useRef({ width: 1, height: 1 });
  const configRef = useRef({ color, width: strokeWidth });
  const onGrant = useEffectEvent((event: GestureResponderEvent) => {
    const next = {
      ...configRef.current,
      id: uuidv4(),
      points: [
        annotationPoint(
          layoutRef.current,
          event.nativeEvent.locationX,
          event.nativeEvent.locationY,
        ),
      ],
    };
    currentRef.current = next;
    setCurrent(next);
    setRedoStrokes([]);
  });
  const onMove = useEffectEvent((event: GestureResponderEvent) => {
    const previous = currentRef.current;
    if (!previous) return;
    const nextPoint = annotationPoint(
      layoutRef.current,
      event.nativeEvent.locationX,
      event.nativeEvent.locationY,
    );
    const last = previous.points.at(-1)!;
    if (Math.hypot(nextPoint.x - last.x, nextPoint.y - last.y) < 0.0015) return;
    const next = { ...previous, points: [...previous.points, nextPoint] };
    currentRef.current = next;
    setCurrent(next);
  });
  const onRelease = useEffectEvent(() => {
    const finished = currentRef.current;
    currentRef.current = null;
    setCurrent(null);
    if (finished) setStrokes((previous) => [...previous, finished]);
  });
  const onTerminate = useEffectEvent(() => {
    currentRef.current = null;
    setCurrent(null);
  });
  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: onGrant,
    onPanResponderMove: onMove,
    onPanResponderRelease: onRelease,
    onPanResponderTerminate: onTerminate,
  });
  const outerAspect = display.width / display.height;
  const imageAspect = aspectRatio > 0 ? aspectRatio : 1;
  const canvas =
    imageAspect > outerAspect
      ? { width: display.width, height: display.width / imageAspect }
      : { width: display.height * imageAspect, height: display.height };
  const save = async () => {
    if (saving || strokes.length === 0) return;
    setSaving(true);
    const outcome = await createAnnotatedComposerImageAttachment({
      attachment: props.attachment,
      strokes,
    })
      .then((attachment) => ({ attachment }) as const)
      .catch((error: unknown) => ({ error }) as const);
    setSaving(false);
    if ("error" in outcome) {
      Dialog.alert(
        gt("Could not annotate image"),
        errorDisplayMessage(outcome.error, m) ?? gt("Please try again."),
      );
      return;
    }
    if (!props.onSave(outcome.attachment)) {
      Dialog.alert(
        gt("Could not annotate image"),
        m(
          msg("You can attach up to {max} attachments per message.", {
            max: PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
          }),
        ),
      );
      return;
    }
    props.onRequestClose();
  };
  return (
    <Modal animationType="slide" onRequestClose={props.onRequestClose}>
      <SafeAreaView className="flex-1 bg-screen" edges={["top", "bottom"]}>
        <SheetHeader
          presentation="inline"
          title={gt("Annotate image")}
          onClose={props.onRequestClose}
          dismissDisabled={saving}
          confirm={{
            label: gt("Add image"),
            disabled: strokes.length === 0,
            loading: saving,
            onPress: () => void save(),
          }}
        />
        <View
          className="min-h-0 flex-1 items-center justify-center bg-black"
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setDisplay({ width: Math.max(1, width), height: Math.max(1, height) });
          }}
        >
          <View
            {...panResponder.panHandlers}
            style={{ width: canvas.width, height: canvas.height }}
            className="relative"
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout;
              layoutRef.current = { width: Math.max(1, width), height: Math.max(1, height) };
            }}
          >
            <Image
              source={{ uri: props.attachment.fileUri ?? props.attachment.previewUri }}
              resizeMode="contain"
              style={{ width: "100%", height: "100%" }}
              onLoad={({ nativeEvent: { source } }) => setAspectRatio(source.width / source.height)}
            />
            <Svg
              pointerEvents="none"
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              style={{ position: "absolute", inset: 0 }}
            >
              {[...strokes, ...(current ? [current] : [])].map((stroke) => (
                <Path
                  key={stroke.id}
                  d={pathData(stroke.points)}
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              ))}
            </Svg>
          </View>
        </View>
        <View className="gap-3 border-t border-border px-4 py-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row gap-1">
              <ControlPill
                icon="arrow.uturn.backward"
                accessibilityLabel={gt("Undo")}
                disabled={strokes.length === 0 || saving}
                onPress={() => {
                  const removed = strokes.at(-1);
                  if (!removed) return;
                  setStrokes((previous) => previous.slice(0, -1));
                  setRedoStrokes((previous) => [removed, ...previous]);
                }}
              />
              <ControlPill
                icon="arrow.uturn.forward"
                accessibilityLabel={gt("Redo")}
                disabled={redoStrokes.length === 0 || saving}
                onPress={() => {
                  const restored = redoStrokes[0];
                  if (!restored) return;
                  setRedoStrokes((previous) => previous.slice(1));
                  setStrokes((previous) => [...previous, restored]);
                }}
              />
              <ControlPill
                icon="trash"
                accessibilityLabel={gt("Clear annotations")}
                disabled={strokes.length === 0 || saving}
                onPress={() => {
                  setStrokes([]);
                  setRedoStrokes([]);
                }}
              />
            </View>
            <View className="flex-row gap-2">
              {WIDTHS.map((width, index) => (
                <Pressable
                  key={width}
                  accessibilityRole="button"
                  accessibilityLabel={
                    [gt("Thin stroke"), gt("Medium stroke"), gt("Thick stroke")][index]
                  }
                  accessibilityState={{ selected: strokeWidth === width }}
                  className="h-10 w-10 items-center justify-center rounded-full"
                  onPress={() => {
                    configRef.current = { color, width };
                    setStrokeWidth(width);
                  }}
                >
                  <View
                    className={
                      strokeWidth === width
                        ? "w-6 rounded-full bg-primary"
                        : "w-6 rounded-full bg-foreground-muted"
                    }
                    style={{ height: 2 + index * 3 }}
                  />
                </Pressable>
              ))}
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-3">
              {COLORS.map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={gt("Use {color} for annotations", { color: value })}
                  accessibilityState={{ selected: color === value }}
                  className={
                    color === value
                      ? "size-9 items-center justify-center rounded-full border-2 border-primary"
                      : "size-9 items-center justify-center rounded-full border border-border"
                  }
                  onPress={() => {
                    configRef.current = { color: value, width: strokeWidth };
                    setColor(value);
                  }}
                >
                  <View
                    className="size-6 rounded-full border border-black/20"
                    style={{ backgroundColor: value }}
                  />
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <Text className="text-center text-xs text-foreground-muted">
            {gt("{count, plural, one {{count} annotation} other {{count} annotations}}", {
              count: strokes.length,
            })}
          </Text>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
