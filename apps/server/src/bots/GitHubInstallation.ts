// @effect-diagnostics-next-line nodeBuiltinImport:off -- GitHub App keys arrive as PKCS#1 or PKCS#8 PEM; Node imports both and verifies HMACs in constant time.
import * as NodeCrypto from "node:crypto";
import { BotGitHubError } from "@renaissancemind/contracts";
import { collectUint8StreamText } from "@renaissancemind/provider-core/server/collectStreamText";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest } from "effect/http";

export function installationJwt(appId: string, pem: string, ms: number) {
  const at = Math.floor(ms / 1000);
  const parts = [
    { alg: "RS256", typ: "JWT" },
    { iat: at - 60, exp: at + 480, iss: appId },
  ]
    .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
    .join(".");
  const key = NodeCrypto.createPrivateKey(pem);
  if (key.asymmetricKeyType !== "rsa") throw new TypeError("Expected an RSA private key");
  return Redacted.make(
    parts + "." + NodeCrypto.sign("RSA-SHA256", Buffer.from(parts), key).toString("base64url"),
  );
}
export function validWebhookSignature(
  body: Uint8Array,
  secret: string,
  signature: string | undefined,
) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const actual = NodeCrypto.createHmac("sha256", secret).update(body).digest();
  return NodeCrypto.timingSafeEqual(actual, Buffer.from(signature.slice(7), "hex"));
}
const token = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({ token: Schema.RedactedFromValue(Schema.String), expires_at: Schema.String }),
  ),
);
const repo = Schema.Struct({ id: Schema.Int, full_name: Schema.String });
const app = Schema.Struct({ id: Schema.Int, slug: Schema.String });
const ref = Schema.Struct({ sha: Schema.String.check(Schema.isPattern(/^[a-f\d]{40}$/i)) });
const pull = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  state: Schema.String,
  updated_at: Schema.String,
  base: ref,
  head: ref,
});
const comment = Schema.Struct({
  id: Schema.Int,
  body: Schema.String,
  html_url: Schema.String,
  issue_url: Schema.String,
  updated_at: Schema.String,
  user: Schema.Struct({ login: Schema.String }),
});
export type Pull = typeof pull.Type;
export type Comment = typeof comment.Type;
const getPull = Schema.decodeEffect(Schema.fromJsonString(pull));
const pulls = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(pull)));
const comments = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(comment)));
const getComment = Schema.decodeEffect(Schema.fromJsonString(comment));
const repository = Schema.decodeEffect(Schema.fromJsonString(repo));
const appInfo = Schema.decodeEffect(Schema.fromJsonString(app));
const permission = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ permission: Schema.String })),
);
const status = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ total_count: Schema.Int, state: Schema.String })),
);
const checks = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      total_count: Schema.Int,
      check_runs: Schema.Array(
        Schema.Struct({ status: Schema.String, conclusion: Schema.NullOr(Schema.String) }),
      ),
    }),
  ),
);
export const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const request = Effect.fn("BotGitHub.request")(function* (
    auth: Redacted.Redacted<string>,
    path: string,
    options?: { post?: Record<string, unknown>; accept?: string },
  ) {
    let req = HttpClientRequest.make(options?.post ? "POST" : "GET")(
      "https://api.github.com" + path,
    ).pipe(
      HttpClientRequest.setHeaders({
        accept: options?.accept ?? "application/vnd.github+json",
        authorization: "Bearer " + Redacted.value(auth),
        "user-agent": "Bottega-Bots",
      }),
    );
    if (options?.post) req = yield* HttpClientRequest.bodyJson(req, options.post);
    const response = yield* http.execute(req).pipe(
      Effect.timeout("20 seconds"),
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      Effect.mapError(() => new BotGitHubError({ reason: "remote" })),
    );
    if (response.status < 200 || response.status > 299) {
      const seconds = Number(response.headers["retry-after"] ?? 0);
      const reset =
        response.headers["x-ratelimit-remaining"] === "0"
          ? Number(response.headers["x-ratelimit-reset"] ?? 0) * 1_000
          : 0;
      const retryAt = Math.max(
        Number.isFinite(reset) ? reset : 0,
        Number.isFinite(seconds) && seconds > 0
          ? (yield* Clock.currentTimeMillis) + seconds * 1000
          : 0,
      );
      return yield* new BotGitHubError({
        reason: "remote",
        status: response.status,
        ...(retryAt ? { retryAt } : {}),
      });
    }
    const body = yield* collectUint8StreamText({
      stream: response.stream,
      maxBytes: 4 * 1024 * 1024,
    }).pipe(Effect.timeout("20 seconds"));
    if (body.truncated || body.invalidUtf8) return yield* new BotGitHubError({ reason: "remote" });
    return body.text;
  }, Effect.scoped);
  return {
    app: (auth: Redacted.Redacted<string>) => request(auth, "/app").pipe(Effect.flatMap(appInfo)),
    mint: (
      auth: Redacted.Redacted<string>,
      installation: string,
      scope: { repository_ids: number[] } | { repositories: string[] },
    ) =>
      request(auth, "/app/installations/" + installation + "/access_tokens", {
        post: {
          ...scope,
          permissions: {
            contents: "read",
            pull_requests: "write",
            checks: "read",
            statuses: "read",
            metadata: "read",
          },
        },
      }).pipe(Effect.flatMap(token)),
    repository: (auth: Redacted.Redacted<string>, slug: string) =>
      request(auth, "/repos/" + slug).pipe(Effect.flatMap(repository)),
    pulls: (auth: Redacted.Redacted<string>, slug: string, page: number) =>
      request(
        auth,
        "/repos/" + slug + "/pulls?state=all&sort=updated&direction=desc&per_page=50&page=" + page,
      ).pipe(Effect.flatMap(pulls)),
    diff: (auth: Redacted.Redacted<string>, slug: string, n: number) =>
      request(auth, "/repos/" + slug + "/pulls/" + n, { accept: "application/vnd.github.diff" }),
    pull: (auth: Redacted.Redacted<string>, slug: string, n: number) =>
      request(auth, "/repos/" + slug + "/pulls/" + n).pipe(Effect.flatMap(getPull)),
    comments: (
      auth: Redacted.Redacted<string>,
      slug: string,
      since: string,
      page: number,
      n?: number,
    ) =>
      request(
        auth,
        "/repos/" +
          slug +
          "/issues/" +
          (n === undefined ? "" : n + "/") +
          "comments?sort=updated&direction=asc&per_page=50&since=" +
          encodeURIComponent(since) +
          "&page=" +
          page,
      ).pipe(Effect.flatMap(comments)),
    comment: (auth: Redacted.Redacted<string>, slug: string, id: string) =>
      request(auth, "/repos/" + slug + "/issues/comments/" + id).pipe(Effect.flatMap(getComment)),
    canAsk: (auth: Redacted.Redacted<string>, slug: string, actor: string) =>
      request(
        auth,
        "/repos/" + slug + "/collaborators/" + encodeURIComponent(actor) + "/permission",
      ).pipe(
        Effect.flatMap(permission),
        Effect.map((r) => ["admin", "write", "maintain"].includes(r.permission)),
      ),
    publish: (auth: Redacted.Redacted<string>, slug: string, n: number, body: string) =>
      request(auth, "/repos/" + slug + "/issues/" + n + "/comments", { post: { body } }).pipe(
        Effect.flatMap(getComment),
      ),
    checks: Effect.fn("BotGitHub.checks")(function* (
      auth: Redacted.Redacted<string>,
      slug: string,
      sha: string,
    ) {
      const prefix = "/repos/" + slug + "/commits/" + sha;
      const combined = yield* request(auth, prefix + "/status").pipe(Effect.flatMap(status));
      let waiting = combined.total_count > 0 && combined.state !== "success",
        failed = ["failure", "error"].includes(combined.state);
      let total = 0;
      for (let page = 1; ; page++) {
        const c = yield* request(auth, prefix + "/check-runs?per_page=100&page=" + page).pipe(
          Effect.flatMap(checks),
        );
        total += c.check_runs.length;
        for (const run of c.check_runs) {
          if (run.status !== "completed") waiting = true;
          else if (!["success", "skipped", "neutral"].includes(run.conclusion ?? "")) failed = true;
        }
        if (total >= c.total_count || c.check_runs.length < 100) break;
      }
      return failed
        ? "failed"
        : waiting
          ? "pending"
          : total + combined.total_count === 0
            ? "none"
            : "passed";
    }),
  };
});
