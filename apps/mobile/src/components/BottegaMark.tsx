import { Image } from "expo-image";
import { BOTTEGA_BRAND_MARK_SOURCE } from "./brandAssets";

export function BottegaMark({ height }: { readonly height: number }) {
  return (
    <Image
      source={BOTTEGA_BRAND_MARK_SOURCE}
      accessibilityLabel="Bottega"
      style={{ width: height, height }}
    />
  );
}
