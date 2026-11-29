import type { NativeLayoutMetrics } from "../lib/reserved-regions";

export function NativeLayoutObserver(_props: {
  readonly observeWorkspaceBar?: boolean;
  readonly workspaceTabLabels?: ReadonlyArray<string>;
  readonly onChange?: (metrics: NativeLayoutMetrics) => void;
}) {
  return null;
}
