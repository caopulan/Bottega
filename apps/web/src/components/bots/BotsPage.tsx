import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { serverEnvironment } from "../../state/server";
import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { offersOpenClawBots, EnvironmentId } from "@renaissancemind/contracts";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { filterCollaborationRooms } from "@renaissancemind/client-runtime/collaboration";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { addEnvironmentPrefillAtom, usePairLinkedEnvironment } from "../../state/linkedThreadView";
import { useLinkedEnvironments } from "../../state/peerLinks";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { BotSelect } from "./BotSelect";
import { BotCreateMenu } from "./BotCreateMenu";
import { useBotEnvironmentIds, usePreferredBotHost } from "./botEnvironments";
import {
  CollaborationCreateDialog,
  CollaborationDirectorySection,
} from "./collaboration/CollaborationDirectorySection";
import { CollaborationRoomWorkspace } from "./collaboration/CollaborationRoomView";
import { useCollaborationDirectory } from "./collaboration/shared";
import { OpenClawAddAgent } from "./openclaw/OpenClawAddAgent";
import { ClawState, OpenClawConnection } from "./openclaw/OpenClawConnection";
import { OpenClawDirectoryRows } from "./openclaw/OpenClawDirectory";
import { OpenClawWorkspace } from "./openclaw/OpenClawWorkspace";
import { ClawNotice, useClawDirectory } from "./openclaw/shared";

export function BotsPage() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/bots" });
  const ids = useBotEnvironmentIds();
  const { environments } = useEnvironments();
  const navigate = useNavigate();
  const known = environments.filter((entry) => offersOpenClawBots(entry.serverConfig));
  const preferred = usePreferredBotHost(ids);
  const primary = usePrimaryEnvironmentId();
  const host =
    search.env === undefined
      ? (known.find((entry) => entry.environmentId === preferred) ?? known[0])
      : known.find((entry) => entry.environmentId === search.env);
  const env = host?.environmentId;
  const via = search.via ?? primary;
  if (
    !env &&
    search.env?.trim() &&
    via &&
    via !== search.env &&
    (search.room || (search.claw && search.agent)) &&
    !environments.some((entry) => entry.environmentId === search.env)
  ) {
    return (
      <SidebarInset>
        <LinkedBotConnection
          key={search.env}
          environmentId={EnvironmentId.make(search.env)}
          viaEnvironmentId={EnvironmentId.make(via)}
        />
      </SidebarInset>
    );
  }
  if (env && search.room && host?.serverConfig?.openClawCollaboration) {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden">
        <CollaborationRoomWorkspace
          key={JSON.stringify([env, search.room])}
          env={env}
          roomId={search.room}
        />
      </SidebarInset>
    );
  }
  if (env && search.claw && search.agent) {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden">
        <OpenClawWorkspace
          key={JSON.stringify([env, search.claw, search.agent])}
          env={env}
          agent={{ bindingId: search.claw, agentId: search.agent }}
          conversation={search.conversation}
          panel={search.panel}
        />
      </SidebarInset>
    );
  }
  return (
    <SidebarInset>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-5 sm:p-8">
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="mr-auto text-lg font-semibold">{gt("Bots")}</h1>
            {env && known.length > 1 && (
              <BotSelect
                label={gt("Environment")}
                value={env}
                options={known.map((entry) => ({
                  value: entry.environmentId,
                  label: openClawEnvironmentLabel(entry, known),
                }))}
                onChange={(id) => void navigate({ to: "/bots", search: { env: id } })}
              />
            )}
            {env && ids.includes(env) && <BotCreateMenu env={env} labeled />}
          </header>
          {env ? (
            <BotDirectory env={env} key={env} />
          ) : (
            <ClawNotice message={gt("Connect to an environment that supports bots.")} />
          )}
        </div>
      </div>
    </SidebarInset>
  );
}

function LinkedBotConnection({
  environmentId,
  viaEnvironmentId,
}: {
  environmentId: EnvironmentId;
  viaEnvironmentId: EnvironmentId;
}) {
  const gt = useGT();
  const router = useRouter();
  const label = useLinkedEnvironments(viaEnvironmentId, environmentId).get(environmentId);
  const pair = usePairLinkedEnvironment({ environmentId, viaEnvironmentId, label: label ?? "" });
  const setPrefill = useAtomSet(addEnvironmentPrefillAtom);
  const [phase, setPhase] = useState<"idle" | "connecting" | "unreachable">("idle");
  const connect = async () => {
    if (!label || phase === "connecting") return;
    const href = router.state.location.href;
    setPhase("connecting");
    const result = await pair();
    setPhase(result.type === "unreachable" ? "unreachable" : "idle");
    if (result.type === "manual" && router.state.location.href === href) {
      setPrefill({ environmentId, label: result.label, host: result.host });
      void router.navigate({ to: "/settings/connections" });
    }
  };
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3">
      {label ? (
        <>
          <p className="text-sm" role="status">
            {phase === "unreachable"
              ? gt("{label} is not reachable from this device", { label })
              : phase === "connecting"
                ? gt("Connecting to {label}…", { label })
                : label}
          </p>
          <Button size="sm" onClick={connect} disabled={phase === "connecting"}>
            <T>Connect to interact</T>
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          onClick={() => void router.navigate({ to: "/settings/connections" })}
        >
          {gt("Add environment")}
        </Button>
      )}
    </div>
  );
}

function BotDirectory({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/bots" });
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const directory = useClawDirectory(env);
  const rooms = useCollaborationDirectory(env);
  const close = () => void navigate({ to: "/bots", search: { env }, replace: true });
  const allRooms = rooms.data?.rooms ?? [];
  const standaloneRooms = allRooms.filter(
    (room) => room.projectId === null && room.workerThreadId === null,
  );
  const visibleRooms = filterCollaborationRooms(standaloneRooms, { query, archived });
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const data = directory.data;
  const unconfigured = data?.state === "unconfigured";
  const hasDirectoryItems =
    Boolean(query || archived) || (data?.agents.length ?? 0) > 0 || standaloneRooms.length > 0;
  const empty =
    data &&
    !unconfigured &&
    (archived || !openClawDirectoryRows(data.agents, query).length) &&
    !visibleRooms.length;
  return (
    <>
      {hasDirectoryItems && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-36 flex-1">
            <Input
              aria-label={gt("Search bots")}
              placeholder={gt("Search bots")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {rooms.supported && standaloneRooms.some((room) => room.archived) && (
            <Button
              variant="outline"
              aria-pressed={archived}
              onClick={() => setArchived(!archived)}
            >
              {gt("Archived rooms")}
            </Button>
          )}
          {data && <ClawState env={env} directory={data} />}
        </div>
      )}
      <ClawNotice
        message={
          directory.error || rooms.error || (!data && directory.isPending ? gt("Loading…") : null)
        }
      />
      {unconfigured && !archived && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-card/40 px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            {gt("Connect an OpenClaw Gateway to chat with bots and create rooms.")}
          </span>
          {canConfigure && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: "/bots", search: { env, view: "gateway" } })}
            >
              {gt("Connect OpenClaw")}
            </Button>
          )}
        </div>
      )}
      {data && !archived && data.agents.length > 0 && (
        <div className="divide-y divide-border rounded-xl border border-border bg-card px-1.5 py-1">
          <OpenClawDirectoryRows env={env} directory={data} query={query} />
        </div>
      )}
      {rooms.supported && (
        <CollaborationDirectorySection env={env} query={query} archived={archived} />
      )}
      {empty && !directory.error && !rooms.error && <ClawNotice message={gt("No bots found.")} />}
      {(search.view === "gateway" || search.view === "settings") && data && (
        <OpenClawConnection env={env} directory={data} close={close} />
      )}
      {search.view === "new-agent" && data && (
        <OpenClawAddAgent env={env} directory={data} close={close} />
      )}
      {search.view === "new-room" &&
        (rooms.supported ? (
          <CollaborationCreateDialog env={env} projectId={search.project} onClose={close} />
        ) : (
          <ClawNotice
            message={gt("OpenClaw bot collaboration is not enabled on this environment.")}
          />
        ))}
    </>
  );
}
