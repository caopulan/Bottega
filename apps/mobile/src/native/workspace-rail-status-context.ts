import { createContext } from "react";
import type { StackHeaderConfigProps } from "react-native-screens";

export type NativeWorkspaceRailItem = NonNullable<
  NonNullable<StackHeaderConfigProps["ios"]>["trailingItems"]
>[number];

/** UIKit owns the vertical rail, including the hit targets of these menu items. */
export const WorkspaceRailStatusContext = createContext<ReadonlyArray<NativeWorkspaceRailItem>>([]);
