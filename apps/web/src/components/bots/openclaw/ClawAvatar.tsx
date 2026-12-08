import { openClawAvatarFallback } from "@renaissancemind/client-runtime/openClawTranscript";
import type { OpenClawAgentAvatar } from "@renaissancemind/contracts";
import { useState } from "react";
import { cn } from "~/lib/utils";
import openClawLogo from "../../mcp/logos/openclaw.png";

export function ClawAvatar({
  small,
  avatar,
  name,
  identity,
  className,
}: {
  readonly small?: boolean;
  readonly avatar?: OpenClawAgentAvatar | undefined;
  readonly name?: string | undefined;
  readonly identity?: string | undefined;
  readonly className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const size = className ?? (small ? "size-5 rounded" : "size-8 rounded-lg");
  if (avatar?.kind === "image" && avatar.url !== failed) {
    return (
      <img
        alt=""
        src={avatar.url}
        onError={() => setFailed(avatar.url)}
        referrerPolicy="no-referrer"
        draggable={false}
        className={cn("shrink-0 object-cover", size)}
      />
    );
  }
  if (avatar?.kind === "text")
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden leading-none",
          size,
        )}
      >
        {avatar.text}
      </span>
    );
  if (!name && !identity)
    return (
      <img
        alt=""
        draggable={false}
        src={openClawLogo}
        className={cn("shrink-0 object-contain", size)}
      />
    );
  const fallback = openClawAvatarFallback(name || identity || "", identity);
  return (
    <span
      aria-hidden
      style={{ backgroundColor: fallback.color }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden leading-none font-semibold text-white",
        small ? "text-3xs" : "text-xs",
        size,
      )}
    >
      {fallback.initials}
    </span>
  );
}
