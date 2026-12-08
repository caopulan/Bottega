// @effect-diagnostics-next-line nodeBuiltinImport:off -- The opaque endpoint token is compared in constant time.
import * as NodeCrypto from "node:crypto";
import { BotGitHubError } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";
import * as Store from "./BotStore.ts";
import * as SecretStore from "../auth/ServerSecretStore.ts";
import * as GitHub from "./GitHubInstallation.ts";
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const problem = (reason: BotGitHubError["reason"]) => new BotGitHubError({ reason });
const facts = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      action: Schema.optional(Schema.String),
      installation: Schema.Struct({ id: Schema.Int }),
      repository: Schema.Struct({ id: Schema.Int }),
      number: Schema.optional(Schema.Int),
      issue: Schema.optional(
        Schema.Struct({ number: Schema.Int, pull_request: Schema.optional(Schema.Unknown) }),
      ),
      comment: Schema.optional(Schema.Struct({ id: Schema.Int })),
    }),
  ),
);
export const hookPrefix = "bot-github-";
export const isGitHubHook = (hookId: string) => hookId.startsWith(hookPrefix);
export const hookKey = (id: string) => "bot-webhook-" + id;
function matchesToken(a: string, b: string) {
  const hash = (v: string) => NodeCrypto.createHash("sha256").update(v).digest();
  return NodeCrypto.timingSafeEqual(hash(a), hash(b));
}
export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql,
    secrets = yield* SecretStore.ServerSecretStore;
  return Effect.fn("BotWebhook.admit")(function* (
    id: string,
    urlToken: string,
    body: Uint8Array,
    headers: Readonly<Record<string, string | undefined>>,
  ) {
    const [b] = yield* sql<{
      id: string;
      installation_id: string;
      repo_id: string;
      hook_token: string;
    }>`SELECT b.id,b.installation_id,b.repo_id,b.hook_token FROM bot_github_bindings b JOIN bots owner ON owner.id=b.bot_id WHERE b.id=${id.slice(hookPrefix.length)} AND b.enabled=1 AND owner.lifecycle='active' AND EXISTS(SELECT 1 FROM json_each(owner.project_ids) WHERE value=b.project_id)`;
    if (!(yield* store.enabled) || !b || !matchesToken(b.hook_token, urlToken))
      return yield* problem("denied");
    const secret = yield* secrets.get(hookKey(b.id));
    if (
      Option.isNone(secret) ||
      !GitHub.validWebhookSignature(
        body,
        Buffer.from(secret.value).toString("hex"),
        headers["x-hub-signature-256"],
      )
    )
      return yield* problem("denied");
    const idempotency = headers["x-github-delivery"];
    if (!idempotency || idempotency.length > 128) return yield* problem("denied");
    const event = headers["x-github-event"];
    if (
      !["pull_request", "issue_comment", "check_run", "check_suite", "status"].includes(event ?? "")
    )
      return "ignored" as const;
    const data = yield* facts(new TextDecoder().decode(body)).pipe(
      Effect.mapError(() => problem("invalid_payload")),
    );
    if (
      String(data.installation.id) !== b.installation_id ||
      String(data.repository.id) !== b.repo_id
    )
      return yield* problem("denied");
    if (event === "issue_comment" && (!data.issue?.pull_request || data.action !== "created"))
      return "ignored" as const;
    if (
      event === "pull_request" &&
      !["opened", "reopened", "closed", "synchronize"].includes(data.action ?? "")
    )
      return "ignored" as const;
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const ids =
          yield* sql`INSERT INTO bot_github_deliveries(binding_id,delivery_id,number,comment_id,received_at) VALUES(${b.id},${"delivery:" + idempotency},${data.number ?? data.issue?.number ?? null},${data.comment ? String(data.comment.id) : null},${yield* now}) ON CONFLICT DO NOTHING RETURNING binding_id`;
        if (ids.length) yield* sql`UPDATE bot_github_bindings SET next_sync=0 WHERE id=${b.id}`;
        return ids.length ? ("accepted" as const) : ("duplicate" as const);
      }),
    );
  });
});
