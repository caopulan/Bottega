import type {
  EnvironmentId,
  RemoteSurfacePermissionKind,
  RemoteSurfacePermissionState,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import { CheckCircle2Icon, EyeIcon, LockIcon, RefreshCwIcon, ShieldAlertIcon } from "lucide-react";
import { useState } from "react";

import { remoteSurfaceEnvironment } from "../../state/remoteSurfaces";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";

export function SurfacePermissionBlockingCard(props: {
  readonly environmentId: EnvironmentId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly permissions: RemoteSurfacePermissionState;
}) {
  const gt = useGT();
  const requestPermission = useAtomCommand(remoteSurfaceEnvironment.requestPermission);
  const catalogCmd = useAtomCommand(remoteSurfaceEnvironment.catalog);
  const [requesting, setRequesting] = useState<RemoteSurfacePermissionKind | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [openedOnRemote, setOpenedOnRemote] = useState<RemoteSurfacePermissionKind | null>(null);

  const isRemoteMachine = props.targetEnvironmentId !== props.environmentId;

  const handleRequest = async (permission: RemoteSurfacePermissionKind) => {
    setRequesting(permission);
    const result = await requestPermission({
      environmentId: props.environmentId,
      input: {
        targetEnvironmentId: props.targetEnvironmentId,
        permission,
      },
    });
    setRequesting(null);
    if (result._tag === "Success") {
      setOpenedOnRemote(permission);
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title:
            permission === "screen-recording"
              ? gt("Opened Screen Recording Settings on {machine}", { machine: props.targetLabel })
              : gt("Opened Accessibility Settings on {machine}", { machine: props.targetLabel }),
          description: isRemoteMachine
            ? gt(
                "System Settings opened on that remote Mac's screen. Toggle Bottega Surface Host there once, and streaming will start here automatically.",
              )
            : gt(
                "Enable Bottega Surface Host in System Settings, and streaming will start automatically.",
              ),
        }),
      );
    } else {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not open System Settings"),
          description: gt("Verify that {machine} is reachable.", { machine: props.targetLabel }),
        }),
      );
    }
  };

  const handleRecheck = async () => {
    setRechecking(true);
    const result = await catalogCmd({
      environmentId: props.environmentId,
      input: {
        targetEnvironmentId: props.targetEnvironmentId,
        includeInstalled: false,
        includeIcons: false,
      },
    });
    setRechecking(false);
    if (result._tag === "Success" && result.value.permissions.screenRecording !== "granted") {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: gt("Still waiting for Screen Recording on {machine}", {
            machine: props.targetLabel,
          }),
          description: gt(
            "Enable Bottega Surface Host under System Settings → Privacy & Security → Screen Recording on {machine}.",
            { machine: props.targetLabel },
          ),
        }),
      );
    }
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
      {openedOnRemote !== null ? (
        <div className="flex max-w-md items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-left text-xs">
          <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-foreground" />
          <p className="text-muted-foreground leading-relaxed">
            <T>
              System Settings is now open on <Var>{props.targetLabel}</Var>&apos;s desktop. Toggle{" "}
              <span className="font-medium text-foreground">Bottega Surface Host</span> on that Mac
              once, then streaming will connect here automatically.
            </T>
          </p>
        </div>
      ) : null}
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
        <Button
          size="sm"
          variant="ghost"
          disabled={rechecking}
          onClick={() => void handleRecheck()}
        >
          <RefreshCwIcon className="size-3.5" />
          {rechecking ? gt("Checking…") : gt("Re-check")}
        </Button>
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
