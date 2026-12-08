import {
  configuredEnvironmentAvatars,
  type EnvironmentAvatar,
  type EnvironmentId,
} from "@renaissancemind/contracts";
import type { ReactNode } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { WindowsIcon } from "./Icons";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";

export function useEnvironmentAvatar(environmentId: EnvironmentId | null) {
  return useClientSettings((settings) =>
    environmentId === null ? null : (settings.environmentAvatars[environmentId] ?? null),
  );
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
  badgePaddingClassName?: string;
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
            className={cn(
              "relative flex size-2.5 shrink-0 items-center justify-center rounded-xs bg-white ring-1 ring-card",
              props.badgePaddingClassName ?? "p-px",
            )}
          >
            <EnvironmentAvatarIcon avatar={avatar} className="size-full" />
          </span>
        ))}
      </span>
    </span>
  );
}

export function SidebarProjectFavicon(props: {
  project: ProjectFaviconProject;
  memberEnvironmentIds?: readonly EnvironmentId[] | undefined;
  className?: string | undefined;
}) {
  const avatars = useClientSettings((settings) => settings.environmentAvatars);
  const entries = configuredEnvironmentAvatars(
    avatars,
    props.memberEnvironmentIds ?? [props.project.environmentId],
  );
  if (entries.length === 0) {
    return <ProjectFavicon project={props.project} className={props.className} />;
  }
  return (
    <EnvironmentAvatarOverlay
      avatars={entries}
      className={cn("size-3.5", props.className)}
      badgePaddingClassName="p-project-avatar-inset"
    >
      <ProjectFavicon project={props.project} className="size-full" />
    </EnvironmentAvatarOverlay>
  );
}
