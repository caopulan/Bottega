import type { ProjectCustomGroup } from "@renaissancemind/contracts";
import { FolderIcon } from "lucide-react";
import { createElement, lazy, Suspense } from "react";

import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "../../projectIconColors";
import { ProjectMonogram } from "../ProjectMonogram";

const LucideGroupIcon = lazy(() =>
  import("../../lib/lucideIconByName").then(({ lucideIconByName: iconByName }) => ({
    default: function LucideGroupIcon(props: { name: string; className: string }) {
      return createElement(iconByName(props.name) ?? FolderIcon, {
        "aria-hidden": true,
        className: props.className,
      });
    },
  })),
);

export function CustomProjectGroupIcon({
  group,
  className,
}: {
  readonly group: Pick<ProjectCustomGroup, "name" | "icon">;
  readonly className?: string | undefined;
}) {
  const icon = group.icon;
  if (icon?.kind === "image") {
    return (
      <img
        src={icon.dataUrl}
        alt=""
        aria-hidden="true"
        className={cn("shrink-0 rounded-xs object-contain", className)}
      />
    );
  }
  if (icon?.kind === "monogram") {
    return <ProjectMonogram text={icon.text} color={icon.color} className={className} />;
  }
  if (icon?.kind === "emoji") {
    return (
      <span
        aria-hidden="true"
        className={cn("inline-flex items-center justify-center leading-none", className)}
      >
        {icon.emoji}
      </span>
    );
  }
  if (icon?.kind === "lucide") {
    const colorClassName = projectIconColorClassName(icon.color);
    const svgClassName = cn("shrink-0", colorClassName, className);
    return (
      <Suspense fallback={<FolderIcon aria-hidden="true" className={svgClassName} />}>
        <LucideGroupIcon name={icon.name} className={svgClassName} />
      </Suspense>
    );
  }
  return <FolderIcon aria-hidden="true" className={cn("shrink-0 text-icon-muted", className)} />;
}
