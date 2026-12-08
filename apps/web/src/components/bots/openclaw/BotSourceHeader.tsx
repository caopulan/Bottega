import { useAtomValue } from "@effect/atom-react";
import {
  createBotSourceAtom,
  type BotSourceThread,
} from "@renaissancemind/client-runtime/openClawSource";
import { resolveLinkedThreadOpen } from "@renaissancemind/client-runtime/linked-thread";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUpRightIcon, MessagesSquareIcon } from "lucide-react";
import { openLinkedThreadRead, resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { useEnvironment } from "~/state/environments";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useLinkedEnvironments } from "~/state/peerLinks";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import { ProjectFavicon } from "../../ProjectFavicon";
import { ProviderInstanceIcon } from "../../chat/ProviderInstanceIcon";

const sourceAtom = createBotSourceAtom({
  threadShellAtom: environmentThreadShells.quietThreadShellAtom,
  threadRefsAtom: environmentThreadShells.threadRefsAtom,
  projectAtom: environmentProjects.projectAtom,
  threadLinkMetadata: orchestrationEnvironment.threadLinkMetadata,
  providersAtom: serverEnvironment.providersValueAtom,
});

export function BotSourceHeader({
  thread,
  viaEnvironmentId,
  hideLink,
}: {
  thread: BotSourceThread;
  viaEnvironmentId: EnvironmentId | null;
  hideLink: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const source = useAtomValue(sourceAtom(thread, viaEnvironmentId));
  const { ref, project, provider, shell } = source;
  const title = source.title || thread.title?.trim() || gt("Thread");
  const own = useEnvironment(ref?.environmentId ?? null);
  const linkedEnvironments = useLinkedEnvironments(
    ref && own?.connection.phase !== "connected" && ref.environmentId !== viaEnvironmentId
      ? viaEnvironmentId
      : null,
    ref?.environmentId,
  );
  const linked = ref ? linkedEnvironments.get(ref.environmentId) : undefined;
  const opensThroughLink =
    ref !== null &&
    viaEnvironmentId !== null &&
    linked !== undefined &&
    resolveLinkedThreadOpen({
      environmentId: ref.environmentId,
      viaEnvironmentId,
      own: own ? { connected: own.connection.phase === "connected" } : undefined,
      linked: true,
    }) === "linked";
  const contents = (
    <>
      <span className="grid min-w-0 flex-1 gap-1">
        {project && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ProjectFavicon project={project} className="size-3.5" />
            <span className="truncate" dir="auto">
              {project.title}
            </span>
          </span>
        )}
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          {provider ? (
            <ProviderInstanceIcon
              driverKind={provider.driverKind}
              displayName={provider.displayName}
              accentColor={provider.accentColor}
              acpRegistryIconUrl={provider.iconUrl}
              iconClassName="size-3.5"
            />
          ) : (
            <MessagesSquareIcon
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <span className="truncate" dir="auto">
            {title}
          </span>
        </span>
      </span>
      {ref && !hideLink && (
        <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
    </>
  );
  const className = "flex min-w-0 w-full items-center gap-2 rounded-md text-start px-3 pt-2 pb-1.5";
  const linkClassName =
    className +
    " hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";
  const ariaLabel = gt("Open source session") + ": " + title;
  if (hideLink || !ref) return <div className={className}>{contents}</div>;
  if (opensThroughLink && viaEnvironmentId && linked !== undefined) {
    return (
      <button
        type="button"
        className={linkClassName}
        aria-label={ariaLabel}
        onClick={() =>
          openLinkedThreadRead({
            navigate,
            panelRef: null,
            intent: "primary",
            target: { ...ref, viaEnvironmentId, label: linked, title },
          })
        }
      >
        {contents}
      </button>
    );
  }
  return (
    <Link
      to="/$environmentId/$threadId"
      params={ref}
      className={linkClassName}
      aria-label={ariaLabel}
      title={title}
      onClick={(event) => {
        if (shell?.lineage.sideChat !== true || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void navigate({
          to: "/$environmentId/$threadId",
          params: resolveThreadOpenRoute(ref, shell),
        });
      }}
    >
      {contents}
    </Link>
  );
}
