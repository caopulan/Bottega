import {
  sidebarStatusHasFlow,
  type SidebarSessionFrame as FrameKind,
} from "@renaissancemind/client-runtime/state/sidebar-presentation";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";

const AnimatedRect = Animated.createAnimatedComponent(Rect);
const COLORS: Record<FrameKind, readonly [string, string]> = {
  working: ["#0ea5e9", "#bae6fd"],
  waiting: ["#71717a", "#e4e4e7"],
  approval: ["#eab308", "#fef08a"],
  woke: ["#eab308", "#fef08a"],
  input: ["#6366f1", "#c7d2fe"],
  request: ["#c026d3", "#f5d0fe"],
  done: ["#10b981", "#a7f3d0"],
  failed: ["#ef4444", "#fecaca"],
};

export function SidebarSessionFrame({
  kind,
  active,
  round = false,
  flow = true,
}: {
  readonly kind: FrameKind;
  readonly active: boolean;
  readonly round?: boolean;
  readonly flow?: boolean;
}) {
  const [color, highlight] = COLORS[kind];
  if (flow && sidebarStatusHasFlow(kind)) {
    return (
      <AnimatedSessionFrame color={color} highlight={highlight} active={active} round={round} />
    );
  }
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: round ? 999 : 8,
          backgroundColor: `${color}14`,
          borderColor: `${color}bf`,
          borderWidth: 1.5,
        },
      ]}
    />
  );
}

function AnimatedSessionFrame({
  color,
  highlight,
  active,
  round,
}: {
  readonly color: string;
  readonly highlight: string;
  readonly active: boolean;
  readonly round: boolean;
}) {
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const width = Math.max(0, bounds.width - 2);
  const height = Math.max(0, bounds.height - 2);
  const radius = round ? Math.min(width, height) / 2 : Math.min(7, height / 2);
  const perimeter = Math.max(1, 2 * (width + height - 4 * radius) + 2 * Math.PI * radius);
  const animated = active && !reducedMotion && width > 0 && height > 0;
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- native perimeter animation follows visible rows and stops when recycled or offscreen
  useEffect(() => {
    progress.set(0);
    if (animated)
      progress.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(progress);
  }, [animated, progress]);
  const beam = useAnimatedProps(() => ({ strokeDashoffset: -progress.get() * perimeter }));
  const secondBeam = useAnimatedProps(() => ({
    strokeDashoffset: -(progress.get() + 0.5) * perimeter,
  }));
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: round ? 999 : 8, backgroundColor: `${color}14` },
      ]}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width !== bounds.width || height !== bounds.height) setBounds({ width, height });
      }}
    >
      {width > 0 && height > 0 ? (
        <Svg width={bounds.width} height={bounds.height}>
          <Rect
            x={1}
            y={1}
            width={width}
            height={height}
            rx={radius}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            strokeOpacity={reducedMotion ? 0.9 : 0.35}
          />
          {animated ? (
            <>
              <AnimatedRect
                x={1}
                y={1}
                width={width}
                height={height}
                rx={radius}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeDasharray={[perimeter * 0.17, perimeter * 0.83]}
                strokeLinecap="round"
                animatedProps={beam}
              />
              <AnimatedRect
                x={1}
                y={1}
                width={width}
                height={height}
                rx={radius}
                fill="none"
                stroke={highlight}
                strokeWidth={2}
                strokeDasharray={[perimeter * 0.07, perimeter * 0.93]}
                strokeLinecap="round"
                animatedProps={secondBeam}
              />
            </>
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}
