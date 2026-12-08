import {
  resolveProjectProviderInstanceEnabled,
  BotGitHubError,
  type BotGitHubReviewMode,
  type ProjectId,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import { resolveProjectSettings } from "@renaissancemind/shared/projectSettings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Secrets from "../auth/ServerSecretStore.ts";
import * as Projects from "../project/ProjectService.ts";
import * as Providers from "../provider/ProviderRegistry.ts";
import * as Settings from "../serverSettings.ts";
import * as Store from "./BotStore.ts";
import * as TextReview from "./BotTextReview.ts";

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const decode = Schema.decodeEffect(Store.botContextJson);
const secretName = (id: string) => "bot-text-" + id;
const unavailable = () => new BotGitHubError({ reason: "text_review" });
export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore,
    sql = store.sql,
    secrets = yield* Secrets.ServerSecretStore;
  const settings = yield* Settings.ServerSettingsService,
    projects = yield* Projects.ProjectService,
    providers = yield* Providers.ProviderRegistry;
  const selected = Effect.fn("BotReviewRunner.selected")(function* (
    botId: string,
    projectId: ProjectId,
  ) {
    yield* store.requireEnabled;
    const bot = yield* store.profile(botId);
    if (bot.lifecycle !== "active" || !bot.projectIds.includes(projectId) || bot.skills.length)
      return yield* unavailable();
    const project = yield* projects.getById(projectId);
    if (Option.isNone(project)) return yield* unavailable();
    const environmentSettings = yield* settings.getSettings;
    const defaults = resolveProjectSettings(environmentSettings, projectId, project.value).settings;
    const choice = bot.modelSelection ?? defaults.defaultModelSelection;
    const provider =
      choice && (yield* providers.getProviders).find((p) => p.instanceId === choice.instanceId);
    if (
      !choice ||
      !provider ||
      !resolveProjectProviderInstanceEnabled(environmentSettings, projectId, choice.instanceId) ||
      (provider.driver !== "codex" && provider.driver !== "claudeAgent")
    )
      return yield* unavailable();
    return {
      model: choice.model,
      instance: choice.instanceId,
      driver: provider.driver as TextReview.TextHost,
    };
  });
  const forget = Effect.fn("BotReviewRunner.forget")(function* (id: string | null) {
    if (id) yield* secrets.remove(secretName(id));
  });
  const configure = Effect.fn("BotReviewRunner.configure")(function* (
    input: typeof BotGitHubReviewMode.Type,
  ) {
    const [binding] = yield* sql<{
      project_id: ProjectId;
      text_key_id: string | null;
    }>`SELECT project_id,text_key_id FROM bot_github_bindings WHERE id=${input.bindingId} AND bot_id=${input.botId} AND disconnected_at IS NULL AND revision=${input.expectedRevision}`;
    if (!binding) return yield* new BotGitHubError({ reason: "stale" });
    const target = input.key ? yield* selected(input.botId, binding.project_id) : null;
    const keyId = input.key ? yield* randomUuidV4 : null;
    if (input.key && keyId)
      yield* secrets.create(secretName(keyId), new TextEncoder().encode(Redacted.value(input.key)));
    const changed =
      yield* sql`UPDATE bot_github_bindings SET text_key_id=${keyId},text_driver=${target?.driver ?? null},text_instance=${target?.instance ?? null},text_model=${target?.model ?? null},revision=revision+1,next_sync=0
      WHERE id=${input.bindingId} AND bot_id=${input.botId} AND revision=${input.expectedRevision} AND disconnected_at IS NULL RETURNING id`.pipe(
        Effect.onError(() => forget(keyId).pipe(Effect.ignore)),
      );
    if (!changed.length) {
      yield* forget(keyId);
      return yield* new BotGitHubError({ reason: "stale" });
    }
    yield* forget(binding.text_key_id);
    yield* store.changed;
  });
  const recover = sql.withTransaction(
    Effect.gen(function* () {
      yield* sql`UPDATE bot_items SET state='needs_you',detail='text_review_uncertain',updated_at=${yield* now},revision=revision+1
     WHERE current_thread IN (SELECT thread_id FROM bot_attempts WHERE phase='text_reviewing') AND state='running'`;
      yield* sql`UPDATE bot_attempts SET phase='text_unknown' WHERE phase='text_reviewing'`;
    }),
  );
  yield* recover;
  const run = Effect.fn("BotReviewRunner.run")(function* <E, R>(input: {
    botId: string;
    projectId: ProjectId;
    bindingId: string;
    itemId: string;
    repository: string;
    base: string;
    head: string;
    diff: Effect.Effect<string, E, R>;
    current: Effect.Effect<boolean, E, R>;
  }) {
    const [record] = yield* sql<{
      keyId: string;
      driver: TextReview.TextHost;
      instance: string;
      model: string;
      thread: string;
      snapshot: string;
    }>`SELECT b.text_key_id AS keyId,b.text_driver AS driver,b.text_instance AS instance,b.text_model AS model,i.current_thread AS thread,a.snapshot
     FROM bot_github_bindings b JOIN bot_github_reviews r ON r.binding_id=b.id JOIN bot_items i ON i.id=r.item_id JOIN bot_attempts a ON a.thread_id=i.current_thread
     WHERE b.id=${input.bindingId} AND b.bot_id=${input.botId} AND b.enabled=1 AND b.text_key_id IS NOT NULL AND r.item_id=${input.itemId}
       AND a.phase='held' AND i.state='needs_you' AND i.detail='external_review' AND r.closed=0 AND r.base_sha=${input.base} AND r.head_sha=${input.head}`;
    if (!record) return;
    const chosen = yield* selected(input.botId, input.projectId);
    if (
      record.driver !== chosen.driver ||
      record.instance !== chosen.instance ||
      record.model !== chosen.model
    )
      return;
    const key = yield* secrets.get(secretName(record.keyId));
    if (Option.isNone(key)) return;
    const snapshot = yield* decode(record.snapshot);
    const instructions = [
      snapshot.identity ?? snapshot.name,
      snapshot.purpose,
      ...snapshot.notes.map((n) => n.body),
    ].join("\n\n");
    const diff = yield* input.diff;
    if (!(yield* input.current)) return;
    const claimed = yield* sql.withTransaction(
      Effect.gen(function* () {
        const row =
          yield* sql`UPDATE bot_attempts SET phase='text_reviewing' WHERE thread_id=${record.thread} AND phase='held' AND EXISTS(
       SELECT 1 FROM bot_items i JOIN bots owner ON owner.id=i.bot_id JOIN bot_github_reviews r ON r.item_id=i.id JOIN bot_github_bindings g ON g.id=r.binding_id
       WHERE i.current_thread=${record.thread} AND i.state='needs_you' AND owner.lifecycle='active' AND owner.revision=${snapshot.revision}
       AND g.enabled=1 AND g.text_key_id=${record.keyId} AND r.base_sha=${input.base} AND r.head_sha=${input.head} AND r.closed=0
       AND (SELECT count(*) FROM bot_attempts x JOIN bot_items y ON y.current_thread=x.thread_id WHERE y.bot_id=i.bot_id AND x.phase IN ('running','text_reviewing','launching'))<owner.max_active
     ) RETURNING thread_id`;
        if (!row.length) return false;
        yield* sql`UPDATE bot_items SET state='running',detail='text_reviewing',updated_at=${yield* now},revision=revision+1 WHERE current_thread=${record.thread}`;
        return true;
      }),
    );
    if (!claimed) return;
    yield* store.changed;
    const operation = Effect.gen(function* () {
      const result = yield* TextReview.review(
        record.driver,
        Redacted.make(new TextDecoder().decode(key.value)),
        {
          model: record.model,
          instructions,
          diff,
          repository: input.repository,
          base: input.base,
          head: input.head,
        },
      );
      if (!(yield* input.current)) return yield* unavailable();
      yield* sql.withTransaction(
        Effect.gen(function* () {
          const saved =
            yield* sql`UPDATE bot_github_reviews SET draft=${result.text},draft_revision=draft_revision+1
         WHERE item_id=${input.itemId} AND binding_id=${input.bindingId} AND base_sha=${input.base} AND head_sha=${input.head} AND closed=0 AND draft='' AND publish_state='draft'
         AND EXISTS(SELECT 1 FROM bot_github_bindings g JOIN bots b ON b.id=g.bot_id WHERE g.id=${input.bindingId} AND g.enabled=1 AND g.text_key_id=${record.keyId} AND b.lifecycle='active' AND EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=${input.projectId}))
         AND EXISTS(SELECT 1 FROM bot_items i JOIN bot_attempts a ON a.thread_id=i.current_thread WHERE i.id=${input.itemId} AND i.state='running' AND i.current_thread=${record.thread} AND a.phase='text_reviewing') RETURNING item_id`;
          if (!saved.length) return yield* unavailable();
          yield* sql`UPDATE bot_attempts SET phase='text_finished',text_input_tokens=${result.inputTokens},text_output_tokens=${result.outputTokens} WHERE thread_id=${record.thread}`;
          yield* sql`UPDATE bot_items SET state='needs_you',detail='publish_ready',result=${result.text},revision=revision+1,updated_at=${yield* now} WHERE current_thread=${record.thread}`;
        }),
      );
    });
    yield* operation.pipe(
      Effect.catch(() =>
        sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`UPDATE bot_attempts SET phase='text_unknown' WHERE thread_id=${record.thread} AND phase IN ('text_reviewing','stopping')`;
            yield* sql`UPDATE bot_items SET state=CASE WHEN state='stopping' THEN 'cancelled' ELSE 'needs_you' END,detail='text_review_uncertain',updated_at=${yield* now},revision=revision+1 WHERE current_thread=${record.thread} AND state IN ('running','stopping')`;
          }),
        ),
      ),
    );
    yield* store.changed;
  });
  return { run, configure, forget };
});
