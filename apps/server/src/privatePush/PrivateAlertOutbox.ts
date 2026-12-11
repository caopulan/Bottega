import { AuthOrchestrationReadScope, type PrivatePushCategory } from "@renaissancemind/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Persist only opaque notification identifiers.
import * as NodeCrypto from "node:crypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { USAGE_RESET_TOLERANCE_MS, usageAlertKey } from "./OtherAlerts.ts";

export type AlertDedupe =
  | { readonly key: string; readonly expiresAt: number }
  | { readonly usageResetAccount: string; readonly expiresAt: number };

export function privateAlertKey(category: PrivatePushCategory, key: string) {
  return NodeCrypto.createHash("sha256")
    .update(category + ":" + key)
    .digest("base64url");
}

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
    dedupe?: AlertDedupe,
  ) {
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        let dedupeKey: string | undefined;
        if (dedupe && "usageResetAccount" in dedupe) {
          // Existing rows hold the original reset estimate and its account-specific hash.
          const account = dedupe.usageResetAccount;
          dedupeKey = privateAlertKey(category, usageAlertKey(account, dedupe.expiresAt));
          const candidates = yield* sql<{
            key: string;
            expires_at: number;
          }>`SELECT key, expires_at FROM private_alert_dedupes
            WHERE expires_at BETWEEN ${dedupe.expiresAt - USAGE_RESET_TOLERANCE_MS} AND ${dedupe.expiresAt + USAGE_RESET_TOLERANCE_MS}`;
          if (
            candidates.some(
              (row) =>
                row.key === privateAlertKey(category, usageAlertKey(account, row.expires_at)),
            )
          )
            return 0;
        } else if (dedupe) {
          dedupeKey = privateAlertKey(category, dedupe.key);
          const existing =
            yield* sql`SELECT 1 FROM private_alert_dedupes WHERE key = ${dedupeKey} AND expires_at > ${now}`;
          if (existing.length > 0) return 0;
        }
        const inserted = yield* sql`INSERT INTO private_bot_push_deliveries
        (device_id, session_id, message_key, payload, expires_at, next_attempt_at, category, bot_key)
        SELECT device_id, session_id, ${key}, ${payload}, ${expiresAt}, ${now}, ${category}, ${botKey}
        FROM (${recipients(now, category, botKey)}) WHERE true ON CONFLICT(device_id, message_key) DO NOTHING RETURNING message_key`;
        if (inserted.length > 0 && dedupe && dedupeKey)
          yield* sql`INSERT INTO private_alert_dedupes (key, expires_at) VALUES (${dedupeKey}, ${dedupe.expiresAt}) ON CONFLICT(key) DO UPDATE SET expires_at = excluded.expires_at`;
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
    yield* sql`DELETE FROM private_alert_dedupes WHERE expires_at <= ${now - USAGE_RESET_TOLERANCE_MS}`;
  });
  const nextWake = Effect.gen(function* () {
    const [row] = yield* sql<{ at: number | null }>`SELECT MIN(at) AS at FROM (
      SELECT MIN(next_attempt_at) AS at FROM private_bot_push_deliveries WHERE payload IS NOT NULL
      UNION ALL SELECT MIN(expires_at) AS at FROM private_bot_push_deliveries)`;
    return row?.at ?? null;
  });
  return { hasRecipients, enqueue, due, authorized, finish, reschedule, prune, nextWake };
});
