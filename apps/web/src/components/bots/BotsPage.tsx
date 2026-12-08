import { useAtomValue } from "@effect/atom-react";
import { serverEnvironment } from "../../state/server";
import { openClawEnvironmentLabel } from "@renaissancemind/client-runtime/openClawChat";
import { offersOpenClawBots, type EnvironmentId } from "@renaissancemind/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { filterCollaborationRooms } from "@renaissancemind/client-runtime/collaboration";
import { openClawDirectoryRows } from "@renaissancemind/client-runtime/openClawChat";
import { useGT } from "gt-react";
import { useState } from "react";
import { useEnvironments } from "../../state/environments";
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
  const host =
    search.env === undefined
      ? (known.find((entry) => entry.environmentId === preferred) ?? known[0])
      : known.find((entry) => entry.environmentId === search.env);
  const env = host?.environmentId;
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

function BotDirectory({ env }: { env: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/bots" });
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const directory = useClawDirectory(env);
  const rooms = useCollaborationDirectory(env);
  const close = () => void navigate({ to: "/bots", search: { env }, replace: true });
  const visibleRooms = filterCollaborationRooms(rooms.data?.rooms ?? [], { query, archived });
  const canConfigure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const data = directory.data;
  const empty =
    data && (archived || !openClawDirectoryRows(data.agents, query).length) && !visibleRooms.length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-36 flex-1"
          aria-label={gt("Search bots")}
          placeholder={gt("Search bots")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {rooms.supported && (
          <Button variant="outline" aria-pressed={archived} onClick={() => setArchived(!archived)}>
            {gt("Archived rooms")}
          </Button>
        )}
        {data && <ClawState env={env} directory={data} />}
      </div>
      <ClawNotice
        message={
          directory.error || rooms.error || (!data && directory.isPending ? gt("Loading…") : null)
        }
      />
      {data && !archived && (
        <div className="divide-y divide-border">
          <OpenClawDirectoryRows env={env} directory={data} query={query} />
        </div>
      )}
      {rooms.supported && (
        <CollaborationDirectorySection env={env} query={query} archived={archived} />
      )}
      {empty && !directory.error && !rooms.error && <ClawNotice message={gt("No bots found.")} />}
      {canConfigure && data?.state === "unconfigured" && !archived && (
        <Button
          className="self-start"
          variant="outline"
          onClick={() => void navigate({ to: "/bots", search: { env, view: "gateway" } })}
        >
          {gt("Connect OpenClaw")}
        </Button>
      )}
      {(search.view === "gateway" || (search.view === "settings" && !search.bot)) && data && (
        <OpenClawConnection env={env} directory={data} close={close} />
      )}
      {(search.view === "new-agent" || search.view === "create") && data && (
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
