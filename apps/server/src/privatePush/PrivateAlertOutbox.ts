import { AuthOrchestrationReadScope, type PrivatePushCategory } from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

interface Delivery {
  readonly device_id: string;
  readonly message_key: string;
  readonly session_id: string;
  readonly payload: string;
  readonly expires_at: number;
  readonly attempts: number;
  readonly category: PrivatePushCategory;
  readonly bot_key: string | null;
}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Recheck the grant when delivering. A phone can unpair while APNs is unavailable.
  const recipients = (
    now: number,
    category: PrivatePushCategory,
    botKey: string | null = null,
  ) => sql`
    SELECT d.device_id, d.session_id FROM private_push_devices d
    JOIN auth_sessions s ON s.session_id = d.session_id
    JOIN private_push_config c ON c.id = 1
    WHERE c.enabled = 1 AND c.alerts_enabled = 1 AND CASE WHEN d.alert_categories_json IS NOT NULL
        THEN json_extract(d.alert_categories_json, '$.' || ${category}) = 1
        ELSE ${category} = 'botMessages' AND d.bot_messages_enabled = 1 END
      AND NOT EXISTS (SELECT 1 FROM private_push_muted_bots WHERE bot_key = ${botKey})
      AND d.alert_token IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at > ${DateTime.formatIso(DateTime.makeUnsafe(now))}
      AND EXISTS (SELECT 1 FROM json_each(s.scopes) WHERE value = ${AuthOrchestrationReadScope})`;
  const hasRecipients = Effect.fn("PrivateAlertOutbox.hasRecipients")(function* (now: number) {
    return (yield* sql`SELECT 1 FROM (${recipients(now, "botMessages")}) LIMIT 1`).length > 0;
  });
  const enqueue = Effect.fn("PrivateAlertOutbox.enqueue")(function* (
    key: string,
    payload: string,
    expiresAt: number,
    now: number,
    category: PrivatePushCategory = "botMessages",
    botKey: string | null = null,
    dedupe?: { readonly key: string; readonly expiresAt: number },
  ) {
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        if (dedupe) {
          const existing =
            yield* sql`SELECT 1 FROM private_alert_dedupes WHERE key = ${dedupe.key} AND expires_at > ${now}`;
          if (existing.length > 0) return 0;
        }
        const inserted = yield* sql`INSERT INTO private_bot_push_deliveries
        (device_id, session_id, message_key, payload, expires_at, next_attempt_at, category, bot_key)
        SELECT device_id, session_id, ${key}, ${payload}, ${expiresAt}, ${now}, ${category}, ${botKey}
        FROM (${recipients(now, category, botKey)}) WHERE true ON CONFLICT(device_id, message_key) DO NOTHING RETURNING message_key`;
        if (inserted.length > 0 && dedupe)
          yield* sql`INSERT INTO private_alert_dedupes (key, expires_at) VALUES (${dedupe.key}, ${dedupe.expiresAt}) ON CONFLICT(key) DO UPDATE SET expires_at = excluded.expires_at`;
        return inserted.length;
      }),
    );
  });
  const due = Effect.fn("PrivateAlertOutbox.due")(function* (now: number) {
    return yield* sql<Delivery>`SELECT device_id, session_id, message_key, payload, expires_at, attempts, category, bot_key
      FROM private_bot_push_deliveries WHERE payload IS NOT NULL AND next_attempt_at <= ${now}
      AND expires_at > ${now} ORDER BY next_attempt_at, rowid LIMIT 32`;
  });
  const authorized = Effect.fn("PrivateAlertOutbox.authorized")(function* (
    row: Delivery,
    now: number,
  ) {
    return (
      (yield* sql`SELECT 1 FROM (${recipients(now, row.category, row.bot_key)})
      WHERE device_id = ${row.device_id} AND session_id = ${row.session_id}`).length > 0
    );
  });
  const finish = Effect.fn("PrivateAlertOutbox.finish")(function* (row: Delivery) {
    yield* sql`UPDATE private_bot_push_deliveries SET payload = NULL
      WHERE device_id = ${row.device_id} AND message_key = ${row.message_key}`;
  });
  const reschedule = Effect.fn("PrivateAlertOutbox.reschedule")(function* (
    row: Delivery,
    next: number,
    reason: "retry" | "backoff",
  ) {
    yield* sql`UPDATE private_bot_push_deliveries SET attempts = attempts + ${reason === "retry" ? 1 : 0}, next_attempt_at = ${next}
      WHERE device_id = ${row.device_id} AND message_key = ${row.message_key}`;
  });
  const prune = Effect.fn("PrivateAlertOutbox.prune")(function* (now: number) {
    yield* sql`DELETE FROM private_bot_push_deliveries WHERE expires_at <= ${now}`;
    yield* sql`DELETE FROM private_alert_dedupes WHERE expires_at <= ${now}`;
  });
  const nextWake = Effect.gen(function* () {
    const [row] = yield* sql<{ at: number | null }>`SELECT MIN(at) AS at FROM (
      SELECT MIN(next_attempt_at) AS at FROM private_bot_push_deliveries WHERE payload IS NOT NULL
      UNION ALL SELECT MIN(expires_at) AS at FROM private_bot_push_deliveries)`;
    return row?.at ?? null;
  });
  return { hasRecipients, enqueue, due, authorized, finish, reschedule, prune, nextWake };
});
