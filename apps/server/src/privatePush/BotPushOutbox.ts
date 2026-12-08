import { AuthOrchestrationReadScope } from "@renaissancemind/contracts";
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
}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Recheck the grant when delivering. A phone can unpair while APNs is unavailable.
  const recipients = (now: number) => sql`
    SELECT d.device_id, d.session_id FROM private_push_devices d
    JOIN auth_sessions s ON s.session_id = d.session_id
    JOIN private_push_config c ON c.id = 1
    WHERE c.enabled = 1 AND c.alerts_enabled = 1 AND d.bot_messages_enabled = 1
      AND d.alert_token IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at > ${DateTime.formatIso(DateTime.makeUnsafe(now))}
      AND EXISTS (SELECT 1 FROM json_each(s.scopes) WHERE value = ${AuthOrchestrationReadScope})`;
  const hasRecipients = Effect.fn("BotPushOutbox.hasRecipients")(function* (now: number) {
    return (yield* sql`SELECT 1 FROM (${recipients(now)}) LIMIT 1`).length > 0;
  });
  const enqueue = Effect.fn("BotPushOutbox.enqueue")(function* (
    key: string,
    payload: string,
    expiresAt: number,
    now: number,
  ) {
    const inserted = yield* sql`INSERT INTO private_bot_push_deliveries
      (device_id, session_id, message_key, payload, expires_at, next_attempt_at)
      SELECT device_id, session_id, ${key}, ${payload}, ${expiresAt}, ${now}
      FROM (${recipients(now)}) WHERE true ON CONFLICT(device_id, message_key) DO NOTHING RETURNING message_key`;
    return inserted.length;
  });
  const due = Effect.fn("BotPushOutbox.due")(function* (now: number) {
    return yield* sql<Delivery>`SELECT device_id, session_id, message_key, payload, expires_at, attempts
      FROM private_bot_push_deliveries WHERE payload IS NOT NULL AND next_attempt_at <= ${now}
      AND expires_at > ${now} ORDER BY next_attempt_at, rowid LIMIT 32`;
  });
  const authorized = Effect.fn("BotPushOutbox.authorized")(function* (row: Delivery, now: number) {
    return (
      (yield* sql`SELECT 1 FROM (${recipients(now)})
      WHERE device_id = ${row.device_id} AND session_id = ${row.session_id}`).length > 0
    );
  });
  const finish = Effect.fn("BotPushOutbox.finish")(function* (row: Delivery) {
    yield* sql`UPDATE private_bot_push_deliveries SET payload = NULL
      WHERE device_id = ${row.device_id} AND message_key = ${row.message_key}`;
  });
  const reschedule = Effect.fn("BotPushOutbox.reschedule")(function* (
    row: Delivery,
    next: number,
    reason: "retry" | "backoff",
  ) {
    yield* sql`UPDATE private_bot_push_deliveries SET attempts = attempts + ${reason === "retry" ? 1 : 0}, next_attempt_at = ${next}
      WHERE device_id = ${row.device_id} AND message_key = ${row.message_key}`;
  });
  const prune = (now: number) =>
    sql`DELETE FROM private_bot_push_deliveries WHERE expires_at <= ${now}`;
  const nextWake = Effect.gen(function* () {
    const [row] = yield* sql<{ at: number | null }>`SELECT MIN(at) AS at FROM (
      SELECT MIN(next_attempt_at) AS at FROM private_bot_push_deliveries WHERE payload IS NOT NULL
      UNION ALL SELECT MIN(expires_at) AS at FROM private_bot_push_deliveries)`;
    return row?.at ?? null;
  });
  return { hasRecipients, enqueue, due, authorized, finish, reschedule, prune, nextWake };
});
