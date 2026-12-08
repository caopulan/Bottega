import { BotGitHubError, type BotGitHubRevision } from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Store from "./BotStore.ts";

export interface Publication {
  marker: string;
  item_id: string;
  base_sha: string;
  head_sha: string;
  revision: number;
  body: string;
  state: string;
  created_at: string;
}
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
export const make = Effect.gen(function* () {
  const store = yield* Store.BotStore;
  const sql = store.sql;
  const claim = Effect.fn("BotPublication.claim")(function* (
    input: typeof BotGitHubRevision.Type,
    marker: string,
    automatic: boolean,
  ) {
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* store.requireEnabled;
        const [draft] = yield* sql<{
          draft: string;
        }>`UPDATE bot_github_reviews SET publish_state='sending'
       WHERE item_id=${input.itemId} AND bot_id=${input.botId} AND base_sha=${input.baseSha} AND head_sha=${input.headSha}
       AND draft_revision=${input.draftRevision} AND draft<>'' AND closed=0 AND publish_state='draft'
       AND NOT EXISTS(SELECT 1 FROM bot_github_publications p WHERE p.item_id=${input.itemId} AND p.state IN ('sending','unknown'))
       AND EXISTS(SELECT 1 FROM bot_items i JOIN bots b ON b.id=i.bot_id JOIN bot_github_bindings g ON g.id=bot_github_reviews.binding_id
          WHERE i.id=${input.itemId} AND i.state NOT IN ('cancelled','stopping','queued','running') AND b.lifecycle='active'
          AND EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=i.project_id)
          AND g.enabled=1 AND g.disconnected_at IS NULL AND (${automatic ? 1 : 0}=0 OR g.auto_publish=1))
       RETURNING draft`;
        if (!draft) return yield* new BotGitHubError({ reason: "stale" });
        const body = draft.draft + "\n\n" + input.headSha + "\n" + marker;
        const [publication] =
          yield* sql<Publication>`INSERT INTO bot_github_publications(marker,item_id,base_sha,head_sha,revision,body,state,created_at)
       VALUES(${marker},${input.itemId},${input.baseSha},${input.headSha},${input.draftRevision},${body},'sending',${yield* now}) RETURNING *`;
        return publication!;
      }),
    );
  });
  const record = Effect.fn("BotPublication.record")(function* (
    pub: Publication,
    comment: { id: number; html_url: string },
  ) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`UPDATE bot_github_publications SET state='posted',comment_url=${comment.html_url},comment_id=${String(comment.id)} WHERE marker=${pub.marker} AND state IN ('sending','unknown')`;
        const actual =
          yield* sql`UPDATE bot_github_reviews SET publish_state='posted',comment_url=${comment.html_url}
       WHERE item_id=${pub.item_id} AND base_sha=${pub.base_sha} AND head_sha=${pub.head_sha} AND draft_revision=${pub.revision} AND publish_state<>'posted' RETURNING item_id`;
        if (actual.length)
          yield* sql`UPDATE bot_items SET state='done',detail='posted',updated_at=${yield* now},revision=revision+1 WHERE id=${pub.item_id} AND state NOT IN ('cancelled','stopping')`;
        yield* sql`UPDATE bot_version_history SET comment_url=${comment.html_url} WHERE item_id=${pub.item_id} AND base_sha=${pub.base_sha} AND head_sha=${pub.head_sha} AND draft_revision=${pub.revision}`;
      }),
    );
    yield* store.flushJournal(pub.item_id);
    yield* store.changed;
  });
  return { claim, record };
});
