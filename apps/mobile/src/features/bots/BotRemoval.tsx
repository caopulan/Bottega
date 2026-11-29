import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotProfile, EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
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
    <View className="gap-2 border-t border-border pt-3">
      <Text>{gt("Delete archived bot")}</Text>
      <Text>
        {gt(
          "{items} work items, {memory} memory versions, {threads} threads, {schedules} automations and {publications} publication records.",
          plan.data,
        )}
      </Text>
      <Text>{gt("Workspace files stay on disk.")}</Text>
      <Button
        label={removeThreads ? gt("Delete associated threads") : gt("Keep associated threads")}
        onPress={() => setRemoveThreads(!removeThreads)}
      />
      <Input
        placeholder={gt("Type the bot name to confirm")}
        value={name}
        onChangeText={setName}
        autoCapitalize="none"
      />
      <Button
        label={gt("Delete bot data")}
        disabled={busy || name !== bot.name}
        tone="danger"
        onPress={async () => {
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
      />
      {message && <Text>{message}</Text>}
    </View>
  );
}
