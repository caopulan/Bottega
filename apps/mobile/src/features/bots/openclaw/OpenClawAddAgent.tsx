import { useAtomValue } from "@effect/atom-react";
import {
  isOpenClawNewAgentId,
  type EnvironmentId,
  type OpenClawDirectory,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../../components/ui/Button";
import { serverEnvironment } from "../../../state/server";
import { Field, Notice, useOpenClawCommand, useOpenClawNavigation } from "./controls";

export function OpenClawAddAgent({
  env,
  directory,
}: {
  env: EnvironmentId;
  directory: typeof OpenClawDirectory.Type;
}) {
  const gt = useGT();
  const go = useOpenClawNavigation(env);
  const command = useOpenClawCommand(env, serverEnvironment.openClawConfigure);
  const allowed = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const [open, setOpen] = useState(false);
  const [agentId, setId] = useState("");
  const [name, setName] = useState("");
  const bindingId = directory.bindingId;
  if (!bindingId || !directory.canCreateAgent || !allowed) return null;
  if (!open)
    return (
      <Button
        label={gt("Add agent")}
        icon="plus"
        disabled={!command.online}
        onPress={() => setOpen(true)}
      />
    );
  const issue =
    agentId && !isOpenClawNewAgentId(agentId)
      ? gt("Use a lowercase ID such as research or code-review.")
      : directory.agents.some((agent) => agent.id === agentId)
        ? gt("An agent with this ID already exists.")
        : "";
  return (
    <View className="gap-3">
      <Field
        label={gt("Agent ID")}
        value={agentId}
        onChangeText={setId}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={64}
        placeholder="research"
      />
      <Field
        label={gt("Display name (optional)")}
        value={name}
        onChangeText={setName}
        maxLength={180}
        placeholder={agentId}
      />
      <Notice text={issue || command.error} />
      <View className="flex-row gap-2">
        <Button
          label={gt("Add agent")}
          tone="primary"
          loading={command.busy}
          disabled={!command.online || !agentId || !!issue}
          onPress={() =>
            void command.run(
              {
                kind: "createAgent",
                bindingId,
                agentId,
                ...(name.trim() ? { name: name.trim() } : {}),
              },
              () => {
                setOpen(false);
                go({ view: "agent", bindingId, agentId });
              },
            )
          }
        />
        <Button label={gt("Cancel")} disabled={command.busy} onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}
