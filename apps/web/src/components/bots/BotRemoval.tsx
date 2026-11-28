import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export function BotRemoval({
  env,
  bot,
  done,
}: {
  env: EnvironmentId;
  bot: BotProfile;
  done: () => void;
}) {
  const gt = useGT(),
    plan = useEnvironmentQuery(
      serverEnvironment.botRemovalPlan({ environmentId: env, input: { botId: bot.id } }),
    );
  const remove = useAtomCommand(serverEnvironment.botsRemove),
    can = useAtomValue(serverEnvironment.botsRemove.permissionAtom(env));
  const [name, setName] = useState(""),
    [removeThreads, setRemoveThreads] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!can || !plan.data) return null;
  return (
    <section className="mt-4 grid max-w-lg gap-3 border-t pt-4">
      <h2 className="font-medium">{gt("Delete archived bot")}</h2>
      <p>
        {gt(
          "{items} work items, {memory} memory versions, {threads} threads, {schedules} automations and {publications} publication records.",
          plan.data,
        )}
      </p>
      <p>{gt("Workspace files stay on disk.")}</p>
      <Button
        variant="outline"
        aria-pressed={removeThreads}
        onClick={() => setRemoveThreads(!removeThreads)}
      >
        {removeThreads ? gt("Delete associated threads") : gt("Keep associated threads")}
      </Button>
      <label>
        {gt("Type the bot name to confirm")}
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div>
        <Button
          variant="destructive"
          disabled={busy || name !== bot.name}
          onClick={async () => {
            setBusy(true);
            const r = await remove({
              environmentId: env,
              input: {
                botId: bot.id,
                expectedRevision: bot.revision,
                confirmName: name,
                removeThreads,
              },
            });
            setBusy(false);
            if (r._tag === "Failure") setMessage(String(squashAtomCommandFailure(r)));
            else done();
          }}
        >
          {gt("Delete bot data")}
        </Button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
