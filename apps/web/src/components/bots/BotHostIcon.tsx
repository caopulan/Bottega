import { resolveEnvironmentMachineKind, type EnvironmentId } from "@renaissancemind/contracts";

import { useEnvironment } from "~/state/environments";
import { EnvironmentAvatarIcon, useEnvironmentAvatar } from "../EnvironmentAvatar";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function BotHostIcon({ env, label }: { env: EnvironmentId; label?: string }) {
  const host = useEnvironment(env);
  const avatar = useEnvironmentAvatar(env);
  const name = label ?? host?.label ?? env;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={name}
            className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
          />
        }
      >
        {avatar ? (
          <EnvironmentAvatarIcon avatar={avatar} className="size-full" />
        ) : (
          <EnvironmentMachineIcon
            kind={resolveEnvironmentMachineKind(host?.serverConfig ?? null)}
            aria-hidden
            className="size-full"
          />
        )}
      </TooltipTrigger>
      <TooltipPopup>{name}</TooltipPopup>
    </Tooltip>
  );
}
