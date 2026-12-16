import type {
  EnvironmentId,
  RemoteSurfacePermissionKind,
  RemoteSurfacePermissionState,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import { EyeIcon, LockIcon, ShieldAlertIcon } from "lucide-react";
import { useState } from "react";

import { remoteSurfaceEnvironment } from "../../state/remoteSurfaces";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";

export function SurfacePermissionBlockingCard(props: {
  readonly environmentId: EnvironmentId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly permissions: RemoteSurfacePermissionState;
}) {
  const gt = useGT();
  const requestPermission = useAtomCommand(remoteSurfaceEnvironment.requestPermission);
  const [requesting, setRequesting] = useState<RemoteSurfacePermissionKind | null>(null);

  const handleRequest = async (permission: RemoteSurfacePermissionKind) => {
    setRequesting(permission);
    await requestPermission({
      environmentId: props.environmentId,
      input: {
        targetEnvironmentId: props.targetEnvironmentId,
        permission,
      },
    });
    setRequesting(null);
  };

  if (props.permissions.screenLocked) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <LockIcon className="size-5" />
        </div>
        <div className="max-w-sm space-y-1">
          <h3 className="font-medium text-foreground text-sm">
            <T>
              <Var>{props.targetLabel}</Var> is locked
            </T>
          </h3>
          <p className="text-muted-foreground text-xs">
            <T>Unlock that Mac to resume live app and screen streaming.</T>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex size-10 items-center justify-center rounded-full bg-muted text-foreground">
        <ShieldAlertIcon className="size-5" />
      </div>
      <div className="max-w-md space-y-1.5">
        <h3 className="font-medium text-foreground text-sm">
          <T>
            Allow Screen Recording on <Var>{props.targetLabel}</Var>
          </T>
        </h3>
        <p className="text-muted-foreground text-xs leading-relaxed">
          <T>
            macOS requires one-time Screen Recording access for Bottega Surface Host before windows
            or displays on <Var>{props.targetLabel}</Var> can stream. Streaming starts automatically
            as soon as access is enabled.
          </T>
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          size="sm"
          disabled={requesting !== null}
          onClick={() => void handleRequest("screen-recording")}
        >
          {requesting === "screen-recording"
            ? gt("Opening System Settings…")
            : gt("Open Screen Recording Settings")}
        </Button>
        {props.permissions.accessibility !== "granted" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={requesting !== null}
            onClick={() => void handleRequest("accessibility")}
          >
            {requesting === "accessibility"
              ? gt("Opening Accessibility…")
              : gt("Also Allow Remote Input")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function SurfaceViewOnlyBanner(props: {
  readonly environmentId: EnvironmentId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
}) {
  const gt = useGT();
  const requestPermission = useAtomCommand(remoteSurfaceEnvironment.requestPermission);
  const [pending, setPending] = useState(false);

  const handleEnableControl = async () => {
    setPending(true);
    await requestPermission({
      environmentId: props.environmentId,
      input: {
        targetEnvironmentId: props.targetEnvironmentId,
        permission: "accessibility",
      },
    });
    setPending(false);
  };

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-1.5 text-xs">
      <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
        <EyeIcon className="size-3.5 shrink-0" />
        <span className="truncate">
          <T>
            View-only: grant Accessibility on <Var>{props.targetLabel}</Var> to type and click
          </T>
        </span>
      </div>
      <div className="shrink-0">
        <Button
          size="xs"
          variant="outline"
          disabled={pending}
          onClick={() => void handleEnableControl()}
        >
          {pending ? gt("Opening…") : gt("Enable Input")}
        </Button>
      </div>
    </div>
  );
}
