import { useAtomValue } from "@effect/atom-react";
import {
  resolveEnvironmentAvatar,
  type EnvironmentAvatar,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import type { ReactNode } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { environmentServerConfigsAtom } from "../state/server";
import { WindowsIcon } from "./Icons";

export function useEnvironmentAvatar(environmentId: EnvironmentId | null) {
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const localAvatar = useClientSettings((settings) =>
    environmentId === null ? null : (settings.environmentAvatars[environmentId] ?? null),
  );
  return environmentId === null
    ? null
    : resolveEnvironmentAvatar(serverConfigs.get(environmentId) ?? null, localAvatar);
}

export function EnvironmentAvatarIcon(props: { avatar: EnvironmentAvatar; className?: string }) {
  if (props.avatar.kind === "windows") {
    return <WindowsIcon aria-hidden="true" className={props.className} />;
  }
  return (
    <img
      src={props.avatar.dataUrl}
      alt=""
      aria-hidden="true"
      className={cn("rounded-xs object-contain", props.className)}
    />
  );
}

export function EnvironmentAvatarOverlay(props: {
  avatars: readonly { environmentId: EnvironmentId; avatar: EnvironmentAvatar }[];
  children: ReactNode;
  className?: string;
}) {
  if (props.avatars.length === 0) return props.children;
  return (
    <span className={cn("relative inline-flex shrink-0 items-center", props.className)}>
      {props.children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-0.5 -bottom-0.5 z-40 flex -space-x-1"
      >
        {props.avatars.map(({ environmentId, avatar }) => (
          <span
            key={environmentId}
            data-environment-avatar={environmentId}
            className="relative flex size-2.5 shrink-0 items-center justify-center rounded-xs bg-white p-px ring-1 ring-card"
          >
            <EnvironmentAvatarIcon avatar={avatar} className="size-full" />
          </span>
        ))}
      </span>
    </span>
  );
}
