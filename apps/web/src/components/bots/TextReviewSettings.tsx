import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { BotGitHubBinding, EnvironmentId } from "@t3tools/contracts";
import * as Redacted from "effect/Redacted";
import { useGT } from "gt-react";
import { useState } from "react";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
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
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const update = async (enabled: boolean) => {
    setBusy(true);
    const r = await save({
      environmentId: env,
      input: {
        botId: binding.botId,
        bindingId: binding.id,
        expectedRevision: binding.revision,
        key: enabled ? Redacted.make(key) : null,
      },
    });
    setBusy(false);
    if (r._tag === "Success") {
      setKey("");
      setError("");
    } else setError(String(squashAtomCommandFailure(r)));
  };
  if (!can) return null;
  return (
    <details className="my-2">
      <summary>
        {gt("Text-only review")}
        {binding.textReviewModel && " · " + binding.textReviewModel}
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        {gt(
          "Sends the verified diff to the selected OpenAI or Anthropic model. The supplied API key is billed separately.",
        )}
      </p>
      {binding.textReviewModel ? (
        <Button variant="outline" disabled={busy} onClick={() => void update(false)}>
          {gt("Disable text-only review")}
        </Button>
      ) : (
        <div className="flex gap-2">
          <Input
            type="password"
            autoComplete="off"
            aria-label={gt("API key for text-only review")}
            placeholder={gt("API key for text-only review")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button disabled={!key.trim() || busy} onClick={() => void update(true)}>
            {gt("Enable text-only review")}
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
