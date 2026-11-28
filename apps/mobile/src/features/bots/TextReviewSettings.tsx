import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotGitHubBinding, EnvironmentId } from "@t3tools/contracts";
import * as Redacted from "effect/Redacted";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/ui/Button";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
export function TextReviewSettings({
  env,
  binding,
}: {
  env: EnvironmentId;
  binding: BotGitHubBinding;
}) {
  const gt = useGT(),
    save = useAtomCommand(serverEnvironment.botGitHubReviewMode),
    can = useAtomValue(serverEnvironment.botGitHubReviewMode.permissionAtom(env));
  const [key, setKey] = useState(""),
    [err, setErr] = useState(""),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const update = async (on: boolean) => {
    setBusy(true);
    const r = await save({
      environmentId: env,
      input: {
        botId: binding.botId,
        bindingId: binding.id,
        expectedRevision: binding.revision,
        key: on ? Redacted.make(key) : null,
      },
    });
    setBusy(false);
    if (r._tag === "Success") {
      setKey("");
      setErr("");
      setOpen(false);
    } else setErr(String(squashAtomCommandFailure(r)));
  };
  if (!can) return null;
  return (
    <View className="gap-2">
      <Button
        size="compact"
        label={
          gt("Text-only review") + (binding.textReviewModel ? " · " + binding.textReviewModel : "")
        }
        onPress={() => {
          setOpen(!open);
          setKey("");
        }}
      />
      {open && (
        <>
          <Text>
            {gt(
              "Sends the verified diff to the selected OpenAI or Anthropic model. The supplied API key is billed separately.",
            )}
          </Text>
          {binding.textReviewModel ? (
            <Button
              label={gt("Disable text-only review")}
              disabled={busy}
              onPress={() => void update(false)}
            />
          ) : (
            <>
              <Input
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                value={key}
                onChangeText={setKey}
                placeholder={gt("API key for text-only review")}
              />
              <Button
                label={gt("Enable text-only review")}
                disabled={busy || !key.trim()}
                onPress={() => void update(true)}
              />
            </>
          )}
        </>
      )}
      {err && <Text>{err}</Text>}
    </View>
  );
}
