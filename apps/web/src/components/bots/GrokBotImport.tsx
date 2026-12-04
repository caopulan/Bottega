import { GROK_BOT_EXPORT_MAX_BYTES, type EnvironmentId } from "@t3tools/contracts";
import { GROK_BOT_EXPORT_PROMPT, parseGrokBotExport } from "@t3tools/client-runtime/grokBotImport";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { useRef, useState } from "react";
import { useAtomCommand } from "../../state/use-atom-command";
import { serverEnvironment } from "../../state/server";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

export function GrokBotImport({
  env,
  onImported,
}: {
  env: EnvironmentId;
  onImported: (id: string) => void;
}) {
  const gt = useGT(),
    file = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState(""),
    [raw, setRaw] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const can = useAtomValue(serverEnvironment.botsImportGrok.permissionAtom(env)),
    command = useAtomCommand(serverEnvironment.botsImportGrok);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onError: () => setError(gt("Select and copy the export request below.")),
  });
  const parsed = raw ? parseGrokBotExport(raw) : null;
  const read = async (source: File | undefined) => {
    if (!source) return;
    setError("");
    setFilename("");
    if (source.size > GROK_BOT_EXPORT_MAX_BYTES) {
      setRaw("");
      setError(gt("Choose a Grok Bot export under 256 KiB."));
      return;
    }
    try {
      setRaw(await source.text());
      setFilename(source.name);
    } catch {
      setError(gt("Could not read this file."));
      setRaw("");
    }
  };
  const submit = async () => {
    if (parsed?.kind !== "ready" || busy) return;
    setBusy(true);
    const result = await command({ environmentId: env, input: parsed.data });
    setBusy(false);
    if (result._tag === "Failure") setError(String(squashAtomCommandFailure(result)));
    else onImported(result.value.botId);
  };
  const message =
    error ||
    (parsed?.kind === "invalid"
      ? gt("Choose the JSON file from the export request, or paste the bot’s JSON reply.")
      : parsed?.kind === "tooLarge"
        ? gt("Choose a Grok Bot export under 256 KiB.")
        : "");
  return (
    <section
      className="grid gap-4"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void read(event.dataTransfer.files[0]);
      }}
    >
      <h1 className="text-xl font-semibold">{gt("Import from Grok Bot")}</h1>
      <p className="text-sm text-muted-foreground">
        {gt(
          "Send the export request to your Grok Bot, then choose its JSON file or paste its reply.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => copyToClipboard(GROK_BOT_EXPORT_PROMPT)}>
          {isCopied ? gt("Copied") : gt("Copy export request")}
        </Button>
        <Button variant="outline" onClick={() => file.current?.click()}>
          {gt("Choose JSON file")}
        </Button>
        <input
          ref={file}
          hidden
          type="file"
          aria-label={gt("Grok Bot export")}
          accept=".json,application/json,text/plain"
          onChange={(e) => {
            void read(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
      </div>
      <details>
        <summary className="cursor-pointer text-sm">{gt("Export request")}</summary>
        <pre className="mt-2 whitespace-pre-wrap break-words text-xs">{GROK_BOT_EXPORT_PROMPT}</pre>
      </details>
      {filename && parsed?.kind === "ready" ? (
        <p className="truncate text-sm text-muted-foreground">{filename}</p>
      ) : (
        <Textarea
          aria-label={gt("Export JSON")}
          placeholder={gt("Paste the JSON reply")}
          value={raw}
          onChange={(e) => {
            setError("");
            setRaw(e.target.value);
          }}
        />
      )}
      {parsed?.kind === "ready" && (
        <div className="rounded-lg border px-3 py-2">
          <strong>{parsed.data.name}</strong>
          <p className="text-xs text-muted-foreground">
            {gt("Topic notes ({count})", { count: parsed.data.topics.length })}
          </p>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <Button
        className="justify-self-start"
        disabled={!can || busy || parsed?.kind !== "ready"}
        onClick={() => void submit()}
      >
        {gt("Import bot")}
      </Button>
    </section>
  );
}
