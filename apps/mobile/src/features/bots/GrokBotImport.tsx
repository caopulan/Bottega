import { useAtomValue } from "@effect/atom-react";
import { GROK_BOT_EXPORT_MAX_BYTES, type EnvironmentId } from "@t3tools/contracts";
import { GROK_BOT_EXPORT_PROMPT, parseGrokBotExport } from "@t3tools/client-runtime/grokBotImport";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { pickBotTextFile } from "./botDocumentPicker";
import * as Clipboard from "expo-clipboard";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text, AppTextInput as Input } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useAtomCommand } from "../../state/use-atom-command";
import { serverEnvironment } from "../../state/server";

export function GrokBotImport({
  env,
  onImported,
}: {
  env: EnvironmentId;
  onImported: (id: string) => void;
}) {
  const gt = useGT(),
    [raw, setRaw] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false);
  const can = useAtomValue(serverEnvironment.botsImportGrok.permissionAtom(env)),
    importBot = useAtomCommand(serverEnvironment.botsImportGrok);
  const data = raw ? parseGrokBotExport(raw) : null;
  const [filename, setFilename] = useState("");
  const pick = async () => {
    const result = await pickBotTextFile(
      ["application/json", "text/plain"],
      GROK_BOT_EXPORT_MAX_BYTES,
    );
    if (!result) return;
    if (result.tooLarge) {
      setFilename("");
      setRaw("");
      setErr(gt("Choose a Grok Bot export under 256 KiB."));
      return;
    }
    setRaw(result.text);
    setFilename(result.name);
    setErr("");
  };
  return (
    <View className="gap-3">
      <Text>
        {gt(
          "Send the export request to your Grok Bot, then choose its JSON file or paste its reply.",
        )}
      </Text>
      <Button
        label={copied ? gt("Copied") : gt("Copy export request")}
        onPress={() =>
          void Clipboard.setStringAsync(GROK_BOT_EXPORT_PROMPT).then(
            () => setCopied(true),
            () => setErr(gt("Could not copy to clipboard.")),
          )
        }
      />
      <Button
        label={gt("Choose JSON file")}
        onPress={() => void pick().catch(() => setErr(gt("Could not read this file.")))}
      />
      {filename && data?.kind === "ready" ? (
        <Text>{filename}</Text>
      ) : (
        <Input
          accessibilityLabel={gt("Export JSON")}
          placeholder={gt("Paste the JSON reply")}
          value={raw}
          multiline
          onChangeText={(value) => {
            setRaw(value);
            setErr("");
          }}
          className="min-h-24 rounded-lg border border-border p-3 text-foreground"
        />
      )}
      {data?.kind === "ready" && (
        <Text>
          {data.data.name} · {gt("Topic notes ({count})", { count: data.data.topics.length })}
        </Text>
      )}
      {err || data?.kind === "invalid" || data?.kind === "tooLarge" ? (
        <Text accessibilityLiveRegion="polite">
          {err ||
            (data?.kind === "tooLarge"
              ? gt("Choose a Grok Bot export under 256 KiB.")
              : gt("Choose the JSON file from the export request, or paste the bot’s JSON reply."))}
        </Text>
      ) : null}
      <Button
        label={gt("Import bot")}
        disabled={!can || busy || data?.kind !== "ready"}
        onPress={async () => {
          if (data?.kind !== "ready") return;
          setBusy(true);
          const result = await importBot({ environmentId: env, input: data.data });
          setBusy(false);
          if (result._tag === "Failure") setErr(String(squashAtomCommandFailure(result)));
          else onImported(result.value.botId);
        }}
      />
    </View>
  );
}
