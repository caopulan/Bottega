import type { ReactNode } from "react";
import { View, type ColorValue, type DimensionValue } from "react-native";

export function UserMessageBubble({
  children,
  color,
  maxWidth = "85%",
  width,
}: {
  children: ReactNode;
  color: ColorValue;
  maxWidth?: DimensionValue;
  width?: DimensionValue | undefined;
}) {
  return (
    <View className="min-w-0 rounded-[20px]" style={{ backgroundColor: color, maxWidth, width }}>
      {children}
    </View>
  );
}
