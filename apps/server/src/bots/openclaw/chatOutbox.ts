import {
  OpenClawError,
  OpenClawInputAttachments,
  type OpenClawChat,
  type OpenClawOperate,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { ServerConfig } from "../../config.ts";
import {
  resolveAttachmentPath,
  parseThreadSegmentFromAttachmentId,
} from "../../attachmentStore.ts";
import { releaseClaimedAttachments } from "../../orchestration-v2/AttachmentClaims.ts";
import { claimOpenClawAttachments } from "./attachmentInputs.ts";
import type { ActiveGateway } from "./assignments.ts";
import { mapGatewayError } from "./gateway.ts";

type Command = Extract<typeof OpenClawOperate.Type, { kind: "outbox" }>;
export type OutboxTarget = Pick<Command, "bindingId" | "agentId" | "sessionKey" | "sessionId">;
type Target = OutboxTarget;
type Item = NonNullable<typeof OpenClawChat.Type.outbox>[number];
type Row = {
  id: string;
  session_id: string;
  revision: number;
  state: Item["state"] | "sent" | "removed";
  text: string;
  reply_to: string | null;
  attachments: string;
  error: string | null;
  signature: string;
  position: number;
};
const live = (row: Row): row is Row & { state: Item["state"] } =>
  row.state !== "sent" && row.state !== "removed";
const files = Schema.fromJsonString(OpenClawInputAttachments);
const encode = Schema.encodeSync(files);
const decode = Schema.decodeUnknownSync(files);
const encodeParts = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
export const outboxTargetKey = (t: Target) =>
  encodeParts([t.bindingId, t.agentId, t.sessionKey, t.sessionId]);

export const makeChatOutbox = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const { attachmentsDir } = yield* ServerConfig;
  const fileContext =
    yield* Effect.context<Effect.Services<ReturnType<typeof releaseClaimedAttachments>>>();
  const claimContext =
    yield* Effect.context<Effect.Services<ReturnType<typeof claimOpenClawAttachments>>>();
  const lock = yield* KeyedLock.make<string>();
  const owner = (t: Target, id: string) =>
    digest
      .digest(Digest.sha256, new TextEncoder().encode(encodeParts([outboxTargetKey(t), id])))
      .pipe(Effect.map(Hex.encode));
  const inputKey = (exact: string, row: Row) =>
    digest
      .digest(
        Digest.sha256,
        new TextEncoder().encode(encodeParts([exact, row.text, row.reply_to ?? ""])),
      )
      .pipe(Effect.map(Hex.encode));
  const where = (t: Target) =>
    sql`binding_id=${t.bindingId} AND agent_id=${t.agentId} AND session_key=${t.sessionKey} AND session_id=${t.sessionId}`;
  const rows = (t: Target) =>
    sql<Row>`SELECT * FROM openclaw_chat_outbox WHERE ${where(t)} AND state NOT IN ('sent','removed') ORDER BY position,id`;
  const listing = Effect.fn("OpenClawOutbox.list")(function* (t: Target) {
    const result =
      yield* sql<Row>`SELECT * FROM openclaw_chat_outbox WHERE binding_id=${t.bindingId} AND agent_id=${t.agentId} AND session_key=${t.sessionKey} AND state NOT IN ('sent','removed') ORDER BY (session_id=${t.sessionId}) DESC,position,id`;
    return result.filter(live).map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      text: row.text,
      revision: row.revision,
      state: row.state,
      attachments: decode(row.attachments),
      ...(row.reply_to ? { replyToId: row.reply_to } : {}),
      ...(row.error ? { error: row.error } : {}),
    }));
  });
  const release = Effect.fn("OpenClawOutbox.release")(function* (t: Target, row: Row) {
    const own = yield* owner(t, row.id);
    const paths = decode(row.attachments).flatMap((file) => {
      if (parseThreadSegmentFromAttachmentId(file.id) !== own) return [];
      const path = resolveAttachmentPath({ attachmentsDir, attachment: file });
      return path ? [path] : [];
    });
    yield* releaseClaimedAttachments(paths).pipe(Effect.provideContext(fileContext));
    yield* sql`UPDATE openclaw_chat_outbox SET attachments='[]' WHERE ${where(t)} AND id=${row.id} AND state IN ('sent','removed')`;
  });
  const markSent = Effect.fn("OpenClawOutbox.accepted")(function* (target: Target, row: Row) {
    yield* sql`UPDATE openclaw_chat_outbox SET state='sent',text='',error=NULL WHERE ${where(target)} AND id=${row.id}`;
    if (row.attachments !== "[]") yield* release(target, row);
  });
  const deliver = Effect.fn("OpenClawOutbox.deliver")(function* (
    active: ActiveGateway,
    target: Target,
    row: Row,
    steer: boolean,
  ) {
    const exact = yield* owner(target, row.id);
    const contentKey = yield* inputKey(exact, row);
    if (steer && !active.gateway.supports("chat.steerNow"))
      return yield* new OpenClawError({ reason: "unsupported" });
    const current = yield* Effect.tryPromise({
      try: () => active.operations.chat({ ...target, limit: 1 }, false),
      catch: mapGatewayError,
    });
    if (current.sessionId !== target.sessionId)
      return yield* new OpenClawError({ reason: "conflict" });
    if (current.active && !steer) return false;
    const key = sql`${where(target)} AND id=${row.id}`;
    yield* sql`UPDATE openclaw_chat_outbox SET state='sending',error=NULL WHERE ${key}`;
    const outcome = yield* Effect.result(
      Effect.tryPromise({
        try: () =>
          active.operations.operate(
            {
              ...target,
              kind: "send",
              requestId: contentKey,
              text: row.text,
              attachments: decode(row.attachments),
              ...(row.reply_to && { replyToId: row.reply_to }),
              queueMode: steer ? "steer" : "followup",
            },
            exact,
          ),
        catch: mapGatewayError,
      }),
    );
    if (outcome._tag === "Failure") {
      const err = outcome.failure;
      const unknown = ["unknown_delivery", "disconnected", "unavailable"].includes(err.reason);
      yield* sql`UPDATE openclaw_chat_outbox SET state=${unknown ? "unknown" : "failed"},error=${err.message} WHERE ${key}`;
      return true;
    }
    yield* markSent(target, row);
    return true;
  });
  const change = Effect.fn("OpenClawOutbox.change")(function* (
    active: ActiveGateway,
    target: Command,
  ) {
    const op = target.change;
    return yield* lock.withLock(
      outboxTargetKey(target),
      Effect.gen(function* () {
        const id = op.action === "enqueue" ? op.requestId : op.itemId;
        const key = sql`${where(target)} AND id=${id}`;
        const [row] = yield* sql<Row>`SELECT * FROM openclaw_chat_outbox WHERE ${key}`;
        if (op.action === "enqueue") {
          const submitted = op.attachments ?? [];
          if (!op.text.trim() && !submitted.length)
            return yield* new OpenClawError({ reason: "invalid" });
          const signature = Hex.encode(
            yield* digest.digest(
              Digest.sha256,
              new TextEncoder().encode(
                encodeParts([op.text, encode(submitted), op.replyToId ?? ""]),
              ),
            ),
          );
          if (row) {
            if (row.signature !== signature)
              return yield* new OpenClawError({ reason: "conflict" });
            return;
          }
          const current = yield* Effect.tryPromise({
            try: () => active.operations.chat({ ...target, limit: 1 }, false),
            catch: mapGatewayError,
          });
          if (current.sessionId !== target.sessionId)
            return yield* new OpenClawError({ reason: "conflict" });
          const pending = yield* rows(target);
          if (pending.length >= 100) return yield* new OpenClawError({ reason: "invalid" });
          const owned = yield* owner(target, id);
          const attachments = yield* claimOpenClawAttachments(owned, id, submitted).pipe(
            Effect.provideContext(claimContext),
          );
          yield* sql`INSERT INTO openclaw_chat_outbox(binding_id,agent_id,session_key,session_id,id,position,revision,text,attachments,reply_to,signature,state)
          VALUES(${target.bindingId},${target.agentId},${target.sessionKey},${target.sessionId},${id},${(pending.at(-1)?.position ?? 0) + 1},0,${op.text},${encode(attachments)},${op.replyToId ?? null},${signature},'queued')`;
          return;
        }
        if (op.action === "remove" && row?.state === "removed") return;
        if (!row || !live(row) || row.revision !== op.revision || row.state === "sending")
          return yield* new OpenClawError({ reason: "conflict" });
        if (op.action === "remove") {
          yield* sql`UPDATE openclaw_chat_outbox SET state='removed',text='',error=NULL WHERE ${key}`;
          if (row.attachments !== "[]") yield* release(target, row);
        } else if (op.action === "sendNow" || op.action === "retry") {
          if (op.action === "sendNow" && row.state === "unknown")
            return yield* new OpenClawError({ reason: "conflict" });
          if (op.action === "retry") {
            if (row.state === "unknown") {
              const runId = yield* inputKey(yield* owner(target, row.id), row);
              const received = yield* Effect.tryPromise({
                try: () => active.operations.receivedInput(target, runId),
                catch: mapGatewayError,
              });
              if (!received) return yield* new OpenClawError({ reason: "unknown_delivery" });
              yield* markSent(target, row);
              return;
            }
            yield* sql`UPDATE openclaw_chat_outbox SET state='queued',error=NULL WHERE ${key}`;
          } else yield* deliver(active, target, row, true);
        } else if (op.action === "edit") {
          if (row.state === "unknown" || (!op.text.trim() && !decode(row.attachments).length))
            return yield* new OpenClawError({ reason: "invalid" });
          yield* sql`UPDATE openclaw_chat_outbox SET text=${op.text},state=${row.state === "paused" ? "paused" : "queued"},error=NULL,revision=revision+1 WHERE ${key}`;
        } else {
          const pending = yield* rows(target);
          const adjacent =
            pending[pending.findIndex((i) => i.id === id) + (op.action === "earlier" ? -1 : 1)];
          if (!adjacent) return;
          yield* sql`UPDATE openclaw_chat_outbox SET position=CASE WHEN id=${id} THEN ${adjacent.position} ELSE ${row.position} END,revision=revision+1
          WHERE ${where(target)} AND id IN (${id},${adjacent.id})`;
        }
      }),
    );
  });
  const targets = (bindingId: string) =>
    sql<Target>`SELECT DISTINCT binding_id AS bindingId,agent_id AS agentId,session_key AS sessionKey,session_id AS sessionId FROM openclaw_chat_outbox WHERE binding_id=${bindingId} AND state NOT IN ('sent','removed')`;
  const drain = Effect.fn("OpenClawOutbox.drain")(function* (active: ActiveGateway, t: Target) {
    return yield* lock.withLock(
      outboxTargetKey(t),
      Effect.gen(function* () {
        const [first] = yield* rows(t);
        if (first?.state === "queued") {
          return yield* deliver(active, t, first, false).pipe(
            Effect.catchTags({
              OpenClawError: Effect.fn("OpenClawOutbox.holdChangedSession")(function* (
                error: OpenClawError,
              ) {
                if (error.reason !== "conflict") return yield* error;
                yield* sql`UPDATE openclaw_chat_outbox SET state='failed',error=${error.message} WHERE ${where(t)} AND id=${first.id}`;
                return true;
              }),
            }),
          );
        }
        return false;
      }),
    );
  });
  yield* sql`UPDATE openclaw_chat_outbox SET state='unknown' WHERE state='sending'`;
  const finished = yield* sql<
    Row & Target
  >`SELECT *,binding_id AS bindingId, agent_id AS agentId, session_key AS sessionKey, session_id AS sessionId FROM openclaw_chat_outbox WHERE state IN ('sent','removed') AND attachments<>'[]'`;
  for (const row of finished) yield* release(row, row);
  const pause = (t: Target) =>
    lock.withLock(
      outboxTargetKey(t),
      sql`UPDATE openclaw_chat_outbox SET state='paused',revision=revision+1 WHERE ${where(t)} AND state='queued'`.pipe(
        Effect.asVoid,
      ),
    );
  return { listing, change, targets, drain, pause };
});
