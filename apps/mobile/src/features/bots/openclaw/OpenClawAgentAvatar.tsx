import { openClawAvatarFallback } from "@renaissancemind/client-runtime/openClawTranscript";
import { Image } from "expo-image";
import { useState } from "react";
import { View } from "react-native";
import type { OpenClawAgentAvatar as Avatar } from "@renaissancemind/contracts";
import { AppText } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";

export function OpenClawAgentAvatar({
  avatar,
  size = 16,
  onImageLoad,
  name,
  identity,
}: {
  readonly avatar?: Avatar | undefined;
  readonly size?: number;
  readonly onImageLoad?: (url: string) => void;
  readonly name?: string | undefined;
  readonly identity?: string | undefined;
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
  if (name || identity) {
    const fallback = openClawAvatarFallback(name || identity || "", identity);
    return (
      <View
        className="items-center justify-center rounded"
        style={{ width: size, height: size, backgroundColor: fallback.color }}
      >
        <AppText
          numberOfLines={1}
          style={{ color: "white", fontSize: Math.max(8, size * 0.43), fontWeight: "600" }}
        >
          {fallback.initials}
        </AppText>
      </View>
    );
  }
  return <SymbolView name="robot" size={size} tintColorClassName="accent-foreground-muted" />;
}
