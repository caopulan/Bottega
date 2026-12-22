import { CompactBrandTitle } from "../../../components/CompactBrandTitle";
import { WorkspaceEnvironmentFilter } from "./WorkspaceEnvironmentFilter";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";

/** The title of a workspace list tab: the brand and the connection status. */
export function WorkspaceBrandTitle(props: {
  readonly accessibilityLabel: string;
  readonly onOpenEnvironments: () => void;
}) {
  return (
    <WorkspaceConnectionTitle
      grow
      onPress={props.onOpenEnvironments}
      trailing={<WorkspaceEnvironmentFilter onOpenEnvironments={props.onOpenEnvironments} />}
      brand={
        <CompactBrandTitle
          allowFontScaling={false}
          accessibilityLabel={props.accessibilityLabel}
          hideStage
        />
      }
    />
  );
}
