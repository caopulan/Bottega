import { useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from "react";
import { Pressable, ScrollView } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion, useReducedMotion } from "react-native-reanimated";

import { HomeProjectFolderIcon } from "./HomeProjectFolderRow";
import type { HomeProjectFolderListItem } from "./homeProjectFolders";

const enter = FadeIn.duration(150).reduceMotion(ReduceMotion.System);
const exit = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

export function ScrolledProjectLogos({
  ref,
  folders,
  onReveal,
}: {
  readonly ref: Ref<(index: number) => void>;
  readonly folders: readonly { index: number; item: HomeProjectFolderListItem }[];
  readonly onReveal: (key: string, animated: boolean) => void;
}) {
  const [firstVisibleIndex, setFirstVisibleIndex] = useState(0);
  useImperativeHandle(ref, () => setFirstVisibleIndex, []);
  const nextFolder = folders.findIndex((folder) => folder.index >= firstVisibleIndex);
  const count = nextFolder < 0 ? folders.length : nextFolder;
  const open = count > 0;
  const reduceMotion = useReducedMotion();
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const followEnd = useRef(true);
  return (
    <Animated.View
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      pointerEvents={open ? "auto" : "none"}
      style={{
        height: open ? 44 : 0,
        opacity: open ? 1 : 0,
        overflow: "hidden",
        transitionProperty: ["height", "opacity"],
        transitionDuration: reduceMotion ? 0 : 150,
      }}
    >
      <ScrollView
        ref={strip}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="flex-row items-center px-2"
        scrollEventThrottle={16}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          followEnd.current = contentSize.width - layoutMeasurement.width - contentOffset.x <= 1;
        }}
        onContentSizeChange={() => {
          if (followEnd.current) strip.current?.scrollToEnd({ animated: false });
        }}
      >
        {folders.slice(0, count).map(({ item }) => (
          <Animated.View key={item.key} entering={enter} exiting={exit}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.project.title}
              className="size-11 items-center justify-center rounded-lg active:bg-thread-hover"
              onPress={() => onReveal(item.key, !reduceMotion)}
            >
              <HomeProjectFolderIcon item={item} />
            </Pressable>
          </Animated.View>
        ))}
      </ScrollView>
    </Animated.View>
  );
}
