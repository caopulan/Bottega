import { createContext, useContext, useLayoutEffect } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";

export const FabScrollContext = createContext<
  ((event: NativeSyntheticEvent<NativeScrollEvent>) => void) | undefined
>(undefined);

export function useFabScroll() {
  return useContext(FabScrollContext);
}

export const FabSuppressionContext = createContext<(() => () => void) | undefined>(undefined);

export function useSuppressAndroidHomeFab(suppressed: boolean) {
  const acquire = useContext(FabSuppressionContext);
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- holds a suppression lease on the enclosing AndroidHomeFabLayout while a descendant overlay owns the bottom slot
  useLayoutEffect(() => {
    if (!suppressed || !acquire) return;
    return acquire();
  }, [suppressed, acquire]);
}
