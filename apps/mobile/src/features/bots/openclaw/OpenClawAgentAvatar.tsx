import { Image } from "expo-image";
import { useState } from "react";
import { View } from "react-native";
import type { OpenClawAgentAvatar as Avatar } from "@t3tools/contracts";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";

export function OpenClawAgentAvatar({
  avatar,
  size = 16,
  onImageLoad,
}: {
  readonly avatar?: Avatar | undefined;
  readonly size?: number;
  readonly onImageLoad?: (url: string) => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (avatar?.kind === "text")
    return (
      <View
        className="items-center justify-center overflow-hidden"
        style={{ width: size, height: size }}
      >
        <AppText numberOfLines={1} style={{ fontSize: size * 0.86, lineHeight: size }}>
          {avatar.text}
        </AppText>
      </View>
    );
  if (avatar?.kind === "image" && failedUrl !== avatar.url)
    return (
      <Image
        source={{ uri: avatar.url }}
        recyclingKey={avatar.url}
        contentFit="contain"
        cachePolicy="memory-disk"
        style={{ width: size, height: size, borderRadius: 3 }}
        onLoad={() => onImageLoad?.(avatar.url)}
        onError={() => setFailedUrl(avatar.url)}
      />
    );
  return <SymbolView name="robot" size={size} tintColorClassName="accent-foreground-muted" />;
}
