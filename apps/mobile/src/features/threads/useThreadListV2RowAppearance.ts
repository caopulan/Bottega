import { useUniwindTheme } from "../../lib/useUniwindTheme";
import { getThreadListV2RowAppearance } from "./thread-list-v2-row-appearance";

export function useThreadListV2RowAppearance(sidebarPane: boolean, selected: boolean) {
  const theme = useUniwindTheme();
  return { theme, rowAppearance: getThreadListV2RowAppearance(theme, sidebarPane, selected) };
}
