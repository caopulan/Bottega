// @effect-diagnostics-next-line nodeBuiltinImport:off -- A fixed SHA-256 fingerprint identifies retries of the same validated intake.
import * as NodeCrypto from "node:crypto";
import {
  BotGitHubError,
  BotSubmitInput,
  type RuntimeMode,
  type BotGitHubBinding,
  type BotGitHubConnect,
  type BotGitHubChange,
  type BotGitHubDraft,
  type BotGitHubRevision,
  type BotGitHubReview,
  type BotGitHubConnectionRef,
  type BotWorkRef,
  SecretReference,
  type ProjectId,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import { parseGitRemoteRepository } from "@renaissancemind/shared/git";
import * as Secrets from "@renaissancemind/secret-provider-core/server/SecretResolver";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SecretStore from "../auth/ServerSecretStore.ts";
import * as PullRequests from "../pullRequest/PullRequestService.ts";
import * as Git from "../vcs/GitVcsDriver.ts";
import * as Projects from "../project/ProjectService.ts";
import { ScheduledTaskWebhookOrigin } from "../scheduledTasks/ScheduledTaskService.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as DueHint from "../scheduling/DueHint.ts";
import * as Store from "./BotStore.ts";
import * as SafeReview from "./BotReviewRunner.ts";
import * as BotPublication from "./BotPublication.ts";
import type { Publication } from "./BotPublication.ts";
import * as BotWebhook from "./BotWebhook.ts";
import * as GitHub from "./GitHubInstallation.ts";

const problem = (reason: BotGitHubError["reason"]) => new BotGitHubError({ reason });
const isGitHubError = Schema.is(BotGitHubError);
export const toGitHubError = (e: unknown) => (isGitHubError(e) ? e : problem("unavailable"));
const encodeDispatch = Schema.encodeEffect(Schema.fromJsonString(BotSubmitInput));
const keyCodec = Schema.fromJsonString(SecretReference);
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
type Binding = {
  id: string;
  bot_id: string;
  project_id: ProjectId;
  repo_id: string;
  repository: string;
  app_id: string;
  app_slug: string;
  installation_id: string;
  key_ref: string | null;
  hook_token: string;
  enabled: number;
  auto_publish: number;
  revision: number;
  cursor: string;
  started_at: string;
  last_sync: string | null;
  issue: string | null;
  next_sync: number;
  text_key_id: string | null;
  text_model: string | null;
};
type ReviewRow = {
  item_id: string;
  binding_id: string | null;
  number: number;
  base_sha: string;
  head_sha: string;
  draft: string;
  draft_revision: number;
  checks: string;
  closed: number;
  publish_state: BotGitHubReview["publishState"];
  comment_url: string | null;
};
const privateKey = (id: string) => "bot-app-" + id;
const toSummary = (b: Binding): BotGitHubBinding => ({
  id: b.id,
  botId: b.bot_id,
  projectId: b.project_id,
  repository: b.repository,
  appSlug: b.app_slug,
  installationId: b.installation_id,
  enabled: Boolean(b.enabled),
  autoPublish: Boolean(b.auto_publish),
  textReviewModel: b.text_model,
  revision: b.revision,
  lastSync: b.last_sync,
  issue: b.issue,
});
function mentions(body: string, slug: string) {
  return body
    .split(/[^A-Za-z0-9_@[\]-]+/)
    .some(
      (word) =>
        word.toLowerCase() === "@" + slug.toLowerCase() ||
        word.toLowerCase() === "@" + slug.toLowerCase() + "[bot]",
    );
}

export function parseBotPullRequest(instruction: string) {
  const urls = Array.from(
    instruction.matchAll(
      /https:\/\/github\.com\/([a-z0-9_.-]+\/[a-z0-9_.-]+)\/pull\/(\d+)(?=$|[\s/?#),.;。，])/gi,
    ),
  );
  const refs = urls
    .map((m) => ({ repository: m[1]!.toLowerCase(), number: Number(m[2]) }))
    .filter((r) => Number.isSafeInteger(r.number) && r.number > 0);
  if (!refs.length) return null;
  const first = refs[0]!;
  return refs.every((r) => r.repository === first.repository && r.number === first.number)
    ? first
    : "ambiguous";
}

const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql,
    api = yield* GitHub.make;
  const projects = yield* Projects.ProjectService,
    secrets = yield* SecretStore.ServerSecretStore,
    resolver = yield* Secrets.SecretResolver;
  const nativePulls = yield* PullRequests.PullRequestService;
  const git = yield* Git.GitVcsDriver;
  const scheduler = yield* Scheduler.Scheduler,
    hint = DueHint.make();
  const lane = yield* Semaphore.make(1);
  const safeReview = yield* SafeReview.make;
  const tokens = new Map<string, { value: Redacted.Redacted<string>; until: number }>();
  const list = Effect.fn("BotGitHub.list")(function* (botId: string) {
    return {
      bindings:
        (yield* sql<Binding>`SELECT * FROM bot_github_bindings WHERE bot_id=${botId} AND disconnected_at IS NULL ORDER BY repository,id`).map(
          toSummary,
        ),
    };
  });
  const binding = Effect.fn("BotGitHub.binding")(function* (
    ref: typeof BotGitHubConnectionRef.Type,
  ) {
    const [row] =
      yield* sql<Binding>`SELECT * FROM bot_github_bindings WHERE id=${ref.bindingId} AND bot_id=${ref.botId} AND disconnected_at IS NULL`;
    if (!row) return yield* problem("binding");
    return row;
  });
  const verifyProject = Effect.fn("BotGitHub.verifyProject")(function* (
    botId: string,
    projectId: ProjectId,
    repository: string,
  ) {
    yield* store.requireEnabled;
    const profile = yield* store.profile(botId);
    if (profile.lifecycle !== "active" || !profile.projectIds.includes(projectId))
      return yield* problem("denied");
    const p = yield* projects.getById(projectId);
    if (Option.isNone(p)) return yield* problem("binding");
    const url = p.value.repositoryIdentity?.locator.remoteUrl;
    const parsed = url && parseGitRemoteRepository(url);
    if (
      !parsed ||
      parsed.host !== "github.com" ||
      parsed.path.toLowerCase() !== repository.toLowerCase()
    )
      return yield* problem("binding");
    return profile;
  });
  const jwt = Effect.fn("BotGitHub.jwt")(function* (id: string, pem: string) {
    const ms = yield* Clock.currentTimeMillis;
    return yield* Effect.try({
      try: () => GitHub.installationJwt(id, pem, ms),
      catch: () => problem("credential"),
    });
  });
  const token = Effect.fn("BotGitHub.token")(function* (b: Binding) {
    if (!b.enabled) return yield* problem("denied");
    const cached = tokens.get(b.id),
      ms = yield* Clock.currentTimeMillis;
    if (cached && cached.until > ms + 60_000) return cached.value;
    const pem = b.key_ref
      ? (yield* resolver.read([yield* Schema.decodeEffect(keyCodec)(b.key_ref)]))[0]
      : Option.match(yield* secrets.get(privateKey(b.id)), {
          onNone: () => undefined,
          onSome: (v) => new TextDecoder().decode(v),
        });
    if (!pem) return yield* problem("credential");
    const t = yield* api.mint(yield* jwt(b.app_id, pem), b.installation_id, {
      repository_ids: [Number(b.repo_id)],
    });
    tokens.set(b.id, { value: t.token, until: Date.parse(t.expires_at) });
    return t.token;
  });
  const connect = Effect.fn("BotGitHub.connect")(function* (input: BotGitHubConnect) {
    yield* verifyProject(input.botId, input.projectId, input.repository);
    const pem = Redacted.isRedacted(input.privateKey)
      ? Redacted.value(input.privateKey)
      : (yield* resolver.read([input.privateKey]))[0];
    if (!pem) return yield* problem("credential");
    const auth = yield* jwt(input.appId, pem),
      app = yield* api.app(auth);
    if (String(app.id) !== input.appId) return yield* problem("credential");
    const t = yield* api.mint(auth, input.installationId, {
      repositories: [input.repository.split("/")[1]!],
    });
    const repo = yield* api.repository(t.token, input.repository);
    if (repo.full_name.toLowerCase() !== input.repository.toLowerCase())
      return yield* problem("binding");
    const id = yield* randomUuidV4,
      hookToken = yield* randomUuidV4,
      at = yield* now;
    const keyRef = Redacted.isRedacted(input.privateKey)
      ? null
      : yield* Schema.encodeEffect(keyCodec)(input.privateKey);
    const insertedBinding = yield* Effect.gen(function* () {
      if (!keyRef) yield* secrets.create(privateKey(id), new TextEncoder().encode(pem));
      yield* secrets.getOrCreateRandom(BotWebhook.hookKey(id), 32);
      const inserted =
        yield* sql<Binding>`INSERT INTO bot_github_bindings(id,bot_id,project_id,repo_id,repository,app_id,app_slug,installation_id,key_ref,hook_token,started_at,cursor)
    VALUES(${id},${input.botId},${input.projectId},${String(repo.id)},${repo.full_name},${input.appId},${app.slug},${input.installationId},${keyRef},${hookToken},${at},${at})
    ON CONFLICT(bot_id,repo_id) WHERE disconnected_at IS NULL DO NOTHING RETURNING *`;
      if (!inserted[0]) {
        return yield* problem("binding");
      }
      return inserted[0];
    }).pipe(
      Effect.onError(() =>
        Effect.all([secrets.remove(privateKey(id)), secrets.remove(BotWebhook.hookKey(id))], {
          discard: true,
        }).pipe(Effect.ignore),
      ),
    );
    tokens.set(id, { value: t.token, until: Date.parse(t.expires_at) });
    yield* hint.invalidate;
    yield* store.changed;
    return toSummary(insertedBinding);
  });
  const review = Effect.fn("BotGitHub.review")(function* (ref: typeof BotWorkRef.Type) {
    const [row] = yield* sql<
      ReviewRow & { repository: string; publisher: string | null }
    >`SELECT r.*, CASE WHEN b.enabled=1 AND b.disconnected_at IS NULL THEN b.app_slug END AS publisher FROM bot_github_reviews r LEFT JOIN bot_github_bindings b ON b.id=r.binding_id WHERE r.item_id=${ref.itemId} AND r.bot_id=${ref.botId}`;
    if (!row) return { review: null };
    const [inFlight] =
      yield* sql`SELECT 1 FROM bot_github_publications WHERE item_id=${ref.itemId} AND state IN ('unknown','sending') LIMIT 1`;
    const history = yield* sql<{
      baseSha: string;
      headSha: string;
      draft: string;
      commentUrl: string | null;
      at: string;
    }>`SELECT base_sha AS baseSha,head_sha AS headSha,substr(draft,1,2000) AS draft,comment_url AS commentUrl,archived_at AS at FROM bot_version_history WHERE item_id=${ref.itemId} ORDER BY archived_at DESC LIMIT 10`;
    const value: BotGitHubReview = {
      history,
      unconfirmed: !!inFlight,
      ...ref,
      repository: row.repository,
      publisher: row.publisher,
      number: row.number,
      baseSha: row.base_sha,
      headSha: row.head_sha,
      draft: row.draft,
      draftRevision: row.draft_revision,
      checks: row.checks,
      closed: Boolean(row.closed),
      publishState: row.publish_state,
      commentUrl: row.comment_url,
    };
    return { review: value };
  });
  const checkRevision = Effect.fn("BotGitHub.checkRevision")(function* (
    i: typeof BotGitHubRevision.Type,
  ) {
    const [r] =
      yield* sql<ReviewRow>`SELECT r.* FROM bot_github_reviews r JOIN bot_items i ON i.id=r.item_id WHERE r.item_id=${i.itemId} AND i.bot_id=${i.botId}`;
    if (
      !r ||
      r.head_sha !== i.headSha ||
      r.base_sha !== i.baseSha ||
      r.draft_revision !== i.draftRevision
    )
      return yield* problem("stale");
    return r;
  });
  const saveDraft = Effect.fn("BotGitHub.saveDraft")(function* (i: typeof BotGitHubDraft.Type) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const r = yield* checkRevision(i);
        if (r.closed || r.publish_state !== "draft") return yield* problem("stale");
        yield* sql`UPDATE bot_github_reviews SET draft=${i.text},draft_revision=draft_revision+1 WHERE item_id=${i.itemId}`;
      }),
    );
    yield* store.changed;
    return yield* review(i);
  });
  const publications = yield* BotPublication.make;
  const reconcile = Effect.fn("BotGitHub.reconcile")(function* (
    b: Binding,
    r: ReviewRow,
    pub: Publication,
    auth: Redacted.Redacted<string>,
  ) {
    const since = DateTime.formatIso(DateTime.makeUnsafe(Date.parse(pub.created_at) - 60_000));
    for (let page = 1; ; page++) {
      const rows = yield* api.comments(auth, b.repository, since, page, r.number);
      const found = rows.find(
        (c) => c.user.login === b.app_slug + "[bot]" && c.body.trimEnd().endsWith(pub.marker),
      );
      if (found) {
        yield* publications.record(pub, found);
        return;
      }
      if (rows.length < 50) break;
    }
    yield* sql`UPDATE bot_github_reviews SET publish_state='unknown' WHERE item_id=${r.item_id} AND publish_state='sending'`;
    yield* sql`UPDATE bot_github_publications SET state='unknown' WHERE marker=${pub.marker} AND state='sending'`;
    yield* store.changed;
    return yield* problem("unknown");
  });
  const publish = Effect.fn("BotGitHub.publish")(function* (
    i: typeof BotGitHubRevision.Type,
    automatic = false,
  ) {
    const r = yield* checkRevision(i);
    if (!r.binding_id) return yield* problem("binding");
    const b = yield* binding({ bindingId: r.binding_id, botId: i.botId });
    yield* verifyProject(b.bot_id, b.project_id, b.repository);
    if (automatic && !b.auto_publish) return yield* problem("denied");
    const auth = yield* token(b);
    if (r.publish_state === "posted") return yield* review(i);
    const [prior] =
      yield* sql<Publication>`SELECT * FROM bot_github_publications WHERE item_id=${i.itemId} AND state IN ('sending','unknown') ORDER BY created_at LIMIT 1`;
    if (prior) {
      yield* reconcile(b, r, prior, auth);
      return yield* review(i);
    }
    if (!r.draft.trim() || r.closed) return yield* problem("pending");
    const remote = yield* api.pull(auth, b.repository, r.number);
    if (remote.state !== "open" || remote.base.sha !== i.baseSha || remote.head.sha !== i.headSha)
      return yield* problem("stale");
    const checks = yield* api.checks(auth, b.repository, i.headSha);
    if (checks !== "passed" && (automatic || checks !== "none")) return yield* problem("pending");
    const marker = "<!-- t3-bot:" + (yield* randomUuidV4) + " -->";
    const pub = yield* publications.claim(i, marker, automatic);
    yield* store.changed;
    const posted = yield* api.publish(auth, b.repository, r.number, pub.body).pipe(Effect.result);
    if (posted._tag === "Success") {
      yield* publications.record(pub, posted.success);
      return yield* review(i);
    }
    const failure = toGitHubError(posted.failure);
    if (failure.status && [400, 401, 403, 404, 410, 422, 429].includes(failure.status)) {
      if (failure.status === 401) tokens.delete(b.id);
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`UPDATE bot_github_publications SET state='rejected' WHERE marker=${marker}`;
          yield* sql`UPDATE bot_github_reviews SET publish_state='draft' WHERE item_id=${i.itemId} AND publish_state='sending'`;
        }),
      );
      yield* store.changed;
      return yield* failure;
    }
    yield* sql`UPDATE bot_github_publications SET state='unknown' WHERE marker=${marker}`;
    yield* sql`UPDATE bot_github_reviews SET publish_state='unknown' WHERE item_id=${i.itemId} AND publish_state='sending'`;
    yield* store.changed;
    return yield* problem("unknown");
  }, lane.withPermit);
  const syncPull = Effect.fn("BotGitHub.syncPull")(function* (
    b: Binding,
    p: GitHub.Pull,
    extra?: { id: number; text: string },
  ) {
    const instruction = [
      "Review " + b.repository + "#" + p.number + " at " + p.head.sha + ".",
      p.title,
      extra?.text,
    ]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 32_000);
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const [old] = yield* sql<
          ReviewRow & { state: BotWorkStateForSync }
        >`SELECT r.*,i.state FROM bot_github_reviews r JOIN bot_items i ON i.id=r.item_id WHERE r.bot_id=${b.bot_id} AND r.number=${p.number} AND (r.repo_id=${b.repo_id} OR (r.repo_id IS NULL AND lower(r.repository)=lower(${b.repository})))`;
        if (!old) {
          if (p.state !== "open") return;
          const item = yield* store.submit(
            {
              botId: b.bot_id,
              projectId: b.project_id,
              requestId: "github:" + b.id + ":" + p.number,
              instruction,
              completion: "Review and publish the approved draft.",
              isolated: true,
            },
            { external: true, ceiling: "approval-required" },
          );
          yield* sql`INSERT INTO bot_github_reviews(item_id,binding_id,bot_id,repository,repo_id,number,base_sha,head_sha) VALUES(${item.id},${b.id},${b.bot_id},${b.repository},${b.repo_id},${p.number},${p.base.sha},${p.head.sha})`;
          return;
        }
        if (old.binding_id !== b.id)
          yield* sql`UPDATE bot_github_reviews SET binding_id=${b.id},repo_id=${b.repo_id},repository=${b.repository} WHERE item_id=${old.item_id}`;
        if (p.state !== "open") {
          if (!old.closed) {
            yield* sql`UPDATE bot_github_reviews SET closed=1 WHERE item_id=${old.item_id}`;
            yield* sql`UPDATE bot_items SET state='needs_you',detail='pr_closed',revision=revision+1 WHERE id=${old.item_id} AND state NOT IN ('done','cancelled')`;
          }
          return;
        }
        if (old.base_sha === p.base.sha && old.head_sha === p.head.sha && !old.closed) {
          if (extra && old.state !== "cancelled")
            yield* store.addFollowup(old.item_id, "comment:" + extra.id, extra.text, [], true);
          return;
        }
        yield* sql`INSERT OR IGNORE INTO bot_version_history(item_id,base_sha,head_sha,draft,comment_url,draft_revision,archived_at) VALUES
          (${old.item_id},${old.base_sha},${old.head_sha},${old.draft},${old.comment_url},${old.draft_revision},${yield* now})`;
        yield* sql`UPDATE bot_github_reviews SET base_sha=${p.base.sha},head_sha=${p.head.sha},draft='',draft_revision=draft_revision+1,
      closed=0,checks='pending',publish_state='draft',comment_url=NULL WHERE item_id=${old.item_id}`;
        if (old.state === "cancelled") return;
        yield* store.replaceExternalAttempt(old.item_id, b.bot_id, b.project_id, instruction);
      }),
    );
  });
  const manualSubmit = Effect.fn("BotGitHub.manualSubmit")(function* (
    input: BotSubmitInput,
    ref: { repository: string; number: number },
    origin?: { external: boolean; ceiling: RuntimeMode; handoff?: boolean },
  ) {
    const serialized = yield* encodeDispatch(input);
    const fingerprint = NodeCrypto.createHash("sha256").update(serialized).digest("hex");
    const [receipt] = yield* sql<{
      fingerprint: string;
      item_id: string;
    }>`SELECT fingerprint,item_id FROM bot_pr_requests WHERE bot_id=${input.botId} AND request_id=${input.requestId}`;
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) return yield* problem("stale");
      return yield* store.detail({ botId: input.botId, itemId: receipt.item_id });
    }
    yield* verifyProject(input.botId, input.projectId, ref.repository);
    const [b] =
      yield* sql<Binding>`SELECT * FROM bot_github_bindings WHERE bot_id=${input.botId} AND project_id=${input.projectId} AND lower(repository)=${ref.repository} AND disconnected_at IS NULL`;
    if (b && !b.enabled) return yield* problem("denied");
    const remote = b
      ? yield* api.pull(yield* token(b), b.repository, ref.number)
      : yield* Effect.gen(function* () {
          const project = yield* projects.getById(input.projectId);
          if (Option.isNone(project)) return yield* problem("binding");
          const data = yield* nativePulls.summary(
            { projectId: input.projectId, host: "github.com", ...ref },
            { bypassCache: true },
          );
          if (data.state !== "open") return yield* problem("pending");
          const cwd = project.value.workspaceRoot;
          const base = yield* git.fetchRefCommit({ cwd, ref: "refs/heads/" + data.baseBranch });
          const head = yield* git.fetchRefCommit({ cwd, ref: "refs/pull/" + ref.number + "/head" });
          if (data.headSha && data.headSha !== head.commitSha) return yield* problem("stale");
          return {
            state: "open",
            title: data.title,
            base: { sha: base.commitSha },
            head: { sha: head.commitSha },
          };
        });
    if (remote.state !== "open") return yield* problem("pending");
    const itemId = yield* sql.withTransaction(
      Effect.gen(function* () {
        const [prior] =
          yield* sql<ReviewRow>`SELECT * FROM bot_github_reviews WHERE bot_id=${input.botId} AND number=${ref.number} AND ((repo_id IS NULL AND lower(repository)=${ref.repository}) OR (${b?.repo_id ?? null} IS NOT NULL AND repo_id=${b?.repo_id ?? null})) LIMIT 1`;
        let id: string;
        if (!prior) {
          const item = yield* store.submit({ ...input, isolated: true }, origin);
          id = item.id;
          yield* sql`INSERT INTO bot_github_reviews(item_id,binding_id,bot_id,repository,repo_id,number,base_sha,head_sha,requires_publish)
        VALUES(${id},${b?.id ?? null},${input.botId},${ref.repository},${b?.repo_id ?? null},${ref.number},${remote.base.sha},${remote.head.sha},0)`;
        } else {
          const source = input.sourceThreadId ? yield* store.turnOwner(input.sourceThreadId) : null;
          if (origin?.handoff || (source && source.botId !== input.botId))
            yield* store.validateHandoff(input);
          id = prior.item_id;
          if (
            prior.head_sha !== remote.head.sha ||
            prior.base_sha !== remote.base.sha ||
            prior.closed
          ) {
            yield* sql`INSERT OR IGNORE INTO bot_version_history(item_id,base_sha,head_sha,draft,comment_url,draft_revision,archived_at) VALUES(${id},${prior.base_sha},${prior.head_sha},${prior.draft},${prior.comment_url},${prior.draft_revision},${yield* now})`;
            yield* sql`UPDATE bot_github_reviews SET base_sha=${remote.base.sha},head_sha=${remote.head.sha},draft='',draft_revision=draft_revision+1,closed=0,publish_state='draft',checks='pending',comment_url=NULL WHERE item_id=${id}`;
            yield* store.replaceExternalAttempt(
              id,
              input.botId,
              input.projectId,
              input.instruction,
            );
          }
          yield* store.addFollowup(
            id,
            "manual:" + input.requestId,
            input.instruction,
            input.attachments ?? [],
            false,
            input.sourceThreadId,
            origin?.ceiling,
          );
        }
        yield* sql`INSERT INTO bot_pr_requests(bot_id,request_id,fingerprint,item_id) VALUES(${input.botId},${input.requestId},${fingerprint},${id})`;
        return id;
      }),
    );
    yield* store.changed;
    return yield* store.detail({ botId: input.botId, itemId });
  }, lane.withPermit);
  type BotWorkStateForSync = "queued" | "running" | "needs_you" | "waiting" | "done" | "cancelled";
  const commentWork = Effect.fn("BotGitHub.commentWork")(function* (
    b: Binding,
    c: GitHub.Comment,
    auth: Redacted.Redacted<string>,
  ) {
    if (c.user.login === b.app_slug + "[bot]" || !mentions(c.body, b.app_slug)) return;
    const n = Number(c.issue_url.split("/").at(-1));
    if (!Number.isSafeInteger(n) || n < 1) return;
    const key = "comment:" + c.id;
    const [seen] = yield* sql<{
      processed: number;
    }>`SELECT processed FROM bot_github_deliveries WHERE binding_id=${b.id} AND delivery_id=${key}`;
    if (seen?.processed) return;
    const associations = yield* sql<{
      bot_id: string;
    }>`SELECT bot_id FROM bot_github_bindings WHERE installation_id=${b.installation_id} AND repo_id=${b.repo_id} AND enabled=1`;
    if (
      associations.length > 1 &&
      !c.body.split(/\s+/).some((word, i, words) => word === b.bot_id && words[i - 1] === "/bot")
    )
      return;
    if (!(yield* api.canAsk(auth, b.repository, c.user.login))) return;
    const pr = yield* api.pull(auth, b.repository, n).pipe(
      Effect.catchIf(
        (e) => isGitHubError(e) && e.status === 404,
        () => Effect.succeed(null),
      ),
    );
    if (!pr) return;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const row =
          yield* sql`INSERT INTO bot_github_deliveries(binding_id,delivery_id,received_at,processed) VALUES(${b.id},${key},${yield* now},1)
      ON CONFLICT(binding_id,delivery_id) DO NOTHING RETURNING binding_id`;
        if (row.length) yield* syncPull(b, pr, { id: c.id, text: c.body });
      }),
    );
  });
  const sync = Effect.fn("BotGitHub.sync")(function* (b: Binding) {
    yield* verifyProject(b.bot_id, b.project_id, b.repository);
    const auth = yield* token(b),
      repo = yield* api.repository(auth, b.repository);
    if (String(repo.id) !== b.repo_id) return yield* problem("binding");
    const at = yield* now;
    const since = DateTime.formatIso(
      DateTime.makeUnsafe(Math.max(Date.parse(b.started_at), Date.parse(b.cursor) - 60_000)),
    );
    for (let page = 1; ; page++) {
      const ps = yield* api.pulls(auth, b.repository, page);
      for (const p of ps) if (Date.parse(p.updated_at) >= Date.parse(since)) yield* syncPull(b, p);
      if (ps.length < 50 || Date.parse(ps.at(-1)!.updated_at) < Date.parse(since)) break;
    }
    for (let page = 1; ; page++) {
      const cs = yield* api.comments(auth, b.repository, since, page);
      for (const c of cs) yield* commentWork(b, c, auth);
      if (cs.length < 50) break;
    }
    const pending = yield* sql<{
      delivery_id: string;
      number: number | null;
      comment_id: string | null;
    }>`SELECT delivery_id,number,comment_id FROM bot_github_deliveries WHERE binding_id=${b.id} AND processed=0 ORDER BY received_at LIMIT 100`;
    for (const d of pending) {
      if (d.comment_id) {
        const c = yield* api.comment(auth, b.repository, d.comment_id).pipe(
          Effect.catchIf(
            (e) => isGitHubError(e) && e.status === 404,
            () => Effect.succeed(null),
          ),
        );
        if (c) yield* commentWork(b, c, auth);
      } else if (d.number) yield* syncPull(b, yield* api.pull(auth, b.repository, d.number));
      yield* sql`UPDATE bot_github_deliveries SET processed=1 WHERE binding_id=${b.id} AND delivery_id=${d.delivery_id}`;
    }
    const opened = yield* sql<
      ReviewRow & { result: string; state: BotWorkStateForSync }
    >`SELECT r.*,i.result,i.state FROM bot_github_reviews r JOIN bot_items i ON i.id=r.item_id
     WHERE r.binding_id=${b.id} AND r.closed=0 AND i.state NOT IN ('cancelled','done')`;
    for (const r of opened) {
      const current = yield* api.pull(auth, b.repository, r.number);
      if (
        current.head.sha !== r.head_sha ||
        current.base.sha !== r.base_sha ||
        current.state !== "open"
      ) {
        yield* syncPull(b, current);
        continue;
      }
      const checks = yield* api.checks(auth, b.repository, r.head_sha);
      yield* sql`UPDATE bot_github_reviews SET checks=${checks},draft=CASE WHEN draft='' THEN ${r.result} ELSE draft END,
     draft_revision=draft_revision+CASE WHEN draft='' AND ${r.result}<>'' THEN 1 ELSE 0 END WHERE item_id=${r.item_id} AND base_sha=${r.base_sha} AND head_sha=${r.head_sha}`;
      if (r.result && (r.state === "needs_you" || r.state === "waiting")) {
        const state = checks === "pending" ? "waiting" : "needs_you",
          detail =
            checks === "pending"
              ? "waiting_ci"
              : checks === "failed"
                ? "failed_ci"
                : "publish_ready";
        yield* sql`UPDATE bot_items SET state=${state},detail=${detail},revision=revision+1,updated_at=${at} WHERE id=${r.item_id} AND (state<>${state} OR detail<>${detail})`;
      }
    }
    yield* sql`UPDATE bot_github_bindings SET cursor=${at},last_sync=${at},issue=NULL,next_sync=${Date.parse(at) + 60_000} WHERE id=${b.id}`;
    yield* store.changed;
  }, lane.withPermit);
  const runDue = Effect.fn("BotGitHub.runDue")(function* () {
    const ms = yield* Clock.currentTimeMillis;
    if (!(yield* store.enabled) || (yield* hint.isIdle(ms))) return;
    const version = yield* hint.version;
    const ready =
      yield* sql<Binding>`SELECT b.* FROM bot_github_bindings b JOIN bots owner ON owner.id=b.bot_id WHERE b.enabled=1 AND owner.lifecycle='active' AND b.next_sync<=${ms} ORDER BY b.next_sync LIMIT 8`;
    for (const b of ready) {
      const synced = yield* sync(b).pipe(Effect.result);
      if (synced._tag === "Failure") {
        const failure = toGitHubError(synced.failure);
        if (failure.status === 401) tokens.delete(b.id);
        yield* sql`UPDATE bot_github_bindings SET issue=${failure.message},next_sync=${Math.max(ms + 300_000, failure.retryAt ?? 0)} WHERE id=${b.id}`;
        yield* store.changed;
        continue;
      }
      if (b.text_key_id) {
        const held =
          yield* sql<ReviewRow>`SELECT r.* FROM bot_github_reviews r JOIN bot_items i ON i.id=r.item_id JOIN bot_attempts a ON a.thread_id=i.current_thread WHERE r.binding_id=${b.id} AND r.closed=0 AND a.phase='held' AND i.detail='external_review' AND i.state='needs_you' ORDER BY i.created_at LIMIT 8`;
        for (const r of held) {
          const current = token(b).pipe(
            Effect.flatMap((auth) => api.pull(auth, b.repository, r.number)),
            Effect.map(
              (p) => p.state === "open" && p.head.sha === r.head_sha && p.base.sha === r.base_sha,
            ),
          );
          yield* safeReview
            .run({
              botId: b.bot_id,
              projectId: b.project_id,
              bindingId: b.id,
              itemId: r.item_id,
              repository: b.repository,
              base: r.base_sha,
              head: r.head_sha,
              current,
              diff: token(b).pipe(Effect.flatMap((auth) => api.diff(auth, b.repository, r.number))),
            })
            .pipe(
              Effect.catch((error) =>
                Effect.logWarning("Bot text review unavailable", {
                  reason: toGitHubError(error).reason,
                }),
              ),
            );
        }
      }
      if (b.auto_publish) {
        const rows =
          yield* sql<ReviewRow>`SELECT r.* FROM bot_github_reviews r JOIN bot_items i ON i.id=r.item_id WHERE r.binding_id=${b.id} AND r.closed=0 AND r.checks='passed' AND r.draft<>'' AND r.publish_state='draft' AND i.state='needs_you' AND NOT EXISTS(SELECT 1 FROM bot_followups f WHERE f.item_id=r.item_id AND f.phase IN ('held','queued','delivering'))`;
        for (const r of rows)
          yield* publish(
            {
              botId: b.bot_id,
              itemId: r.item_id,
              baseSha: r.base_sha,
              headSha: r.head_sha,
              draftRevision: r.draft_revision,
            },
            true,
          ).pipe(
            Effect.catch((error) =>
              Effect.logWarning("Bot publication deferred", {
                reason: toGitHubError(error).reason,
              }),
            ),
          );
      }
    }
    const [next] = yield* sql<{
      due: number | null;
    }>`SELECT min(b.next_sync) AS due FROM bot_github_bindings b JOIN bots owner ON owner.id=b.bot_id WHERE b.enabled=1 AND owner.lifecycle='active'`;
    yield* hint.record(version, next?.due ?? Infinity, ms);
  });
  yield* scheduler.register("bot-github", runDue());
  const change = Effect.fn("BotGitHub.change")(function* (input: typeof BotGitHubChange.Type) {
    const b = yield* binding(input);
    if (b.revision !== input.expectedRevision) return yield* problem("stale");
    if (input.action === "disconnect") {
      yield* sql`UPDATE bot_github_bindings SET enabled=0, auto_publish=0,revision=revision+1,disconnected_at=${yield* now} WHERE id=${b.id} AND revision=${b.revision}`;
      tokens.delete(b.id);
      yield* secrets.remove(privateKey(b.id));
      yield* secrets.remove(BotWebhook.hookKey(b.id));
      yield* safeReview.forget(b.text_key_id);
    } else {
      const enabled = input.action === "pause" ? 0 : input.action === "resume" ? 1 : b.enabled;
      const auto =
        input.action === "enable_auto_publish"
          ? 1
          : input.action === "disable_auto_publish"
            ? 0
            : b.auto_publish;
      yield* sql`UPDATE bot_github_bindings SET enabled=${enabled},auto_publish=${auto},revision=revision+1,next_sync=0 WHERE id=${b.id} AND revision=${b.revision}`;
      if (!enabled) tokens.delete(b.id);
    }
    yield* hint.invalidate;
    yield* store.changed;
    return yield* list(input.botId);
  }, lane.withPermit);
  const endpoint = Effect.fn("BotGitHub.endpoint")(function* (
    input: typeof BotGitHubConnectionRef.Type,
  ) {
    const b = yield* binding(input);
    const secret = yield* secrets.get(BotWebhook.hookKey(b.id));
    if (Option.isNone(secret)) return yield* problem("credential");
    const readOrigin = yield* ScheduledTaskWebhookOrigin;
    const origin = yield* readOrigin;
    const route = BotWebhook.hookPrefix + b.id + "/" + b.hook_token;
    return {
      path: "/api/hooks/" + route,
      url: origin?.relayHookBaseUrl ? origin.relayHookBaseUrl + "/" + route : null,
      secret: Redacted.make(Buffer.from(secret.value).toString("hex")),
    };
  });
  const admitWebhook = yield* BotWebhook.make;
  const webhook = Effect.fn("BotGitHub.webhook")(function* (
    ...args: Parameters<typeof admitWebhook>
  ) {
    const result = yield* admitWebhook(...args);
    if (result === "accepted") yield* hint.invalidate;
    return result;
  });
  return {
    list,
    manualSubmit,
    reviewMode: Effect.fn("BotGitHub.reviewMode")(function* (
      input: Parameters<typeof safeReview.configure>[0],
    ) {
      yield* safeReview.configure(input);
      yield* hint.invalidate;
      return toSummary(yield* binding(input));
    }, lane.withPermit),
    connect,
    review,
    saveDraft,
    publish,
    change,
    endpoint,
    webhook,
    watch: store.watch,
  };
});
export class BotGitHub extends Context.Service<BotGitHub, Effect.Success<typeof make>>()(
  "bottega/bots/BotGitHub",
) {}
export const layer = Layer.effect(BotGitHub, make);
