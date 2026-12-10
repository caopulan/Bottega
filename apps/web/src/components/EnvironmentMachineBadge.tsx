import type { EnvironmentMachineKind } from "@renaissancemind/contracts";

import { cn } from "~/lib/utils";

import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

export function EnvironmentMachineBadge(props: {
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
  readonly className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={props.label}
            className="inline-flex shrink-0 items-center justify-center"
          />
        }
      >
        <EnvironmentMachineIcon
          aria-hidden
          kind={props.machine}
          className={cn("size-3.5 shrink-0", props.className)}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{props.label}</TooltipPopup>
    </Tooltip>
  );
}
