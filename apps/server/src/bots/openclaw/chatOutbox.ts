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
import { makeProjectSend, type ActiveGateway } from "./assignments.ts";
import { mapGatewayError } from "./gateway.ts";

type Command = Extract<typeof OpenClawOperate.Type, { kind: "outbox" }>;
type Send = Extract<typeof OpenClawOperate.Type, { kind: "send" }>;
type Stop = Extract<typeof OpenClawOperate.Type, { kind: "stop" | "stopAll" }>;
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
const deliveryUnconfirmed = (error: OpenClawError) =>
  ["unknown_delivery", "disconnected", "unavailable"].includes(error.reason);
const files = Schema.fromJsonString(OpenClawInputAttachments);
const encode = Schema.encodeSync(files);
const decode = Schema.decodeUnknownSync(files);
const encodeParts = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
export const outboxTargetKey = (t: Target) =>
  encodeParts([t.bindingId, t.agentId, t.sessionKey, t.sessionId]);

export const makeChatOutbox = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const prepareProjectSend = yield* makeProjectSend;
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
  const resume = (t: Target) =>
    sql`UPDATE openclaw_chat_outbox SET state='queued',revision=revision+1 WHERE ${where(t)} AND state='paused'`;
  const currentChat = (active: ActiveGateway, target: Target) =>
    Effect.tryPromise({
      try: () => active.operations.chat({ ...target, limit: 1 }, false),
      catch: mapGatewayError,
    }).pipe(
      Effect.filterOrFail(
        (chat) => chat.sessionId === target.sessionId,
        () => new OpenClawError({ reason: "conflict" }),
      ),
    );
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
    sendNow: boolean,
  ) {
    const exact = yield* owner(target, row.id);
    const contentKey = yield* inputKey(exact, row);
    const current = yield* currentChat(active, target);
    if (current.active && !sendNow) return false;
    const steer = current.active && sendNow;
    if (steer && row.state === "paused") return yield* new OpenClawError({ reason: "conflict" });
    if (steer && !active.gateway.supports("chat.steerNow"))
      return yield* new OpenClawError({ reason: "unsupported" });
    const key = sql`${where(target)} AND id=${row.id}`;
    const input = yield* prepareProjectSend({
      ...target,
      kind: "send",
      requestId: contentKey,
      text: row.text,
      attachments: decode(row.attachments),
      ...(row.reply_to && { replyToId: row.reply_to }),
      queueMode: steer ? "steer" : "followup",
    });
    yield* sql`UPDATE openclaw_chat_outbox SET state='sending',error=NULL WHERE ${key}`;
    const outcome = yield* Effect.result(
      Effect.tryPromise({
        try: () => active.operations.operate(input, exact),
        catch: mapGatewayError,
      }),
    );
    if (outcome._tag === "Failure") {
      const err = outcome.failure;
      const unknown = deliveryUnconfirmed(err);
      yield* sql`UPDATE openclaw_chat_outbox SET state=${unknown ? "unknown" : "failed"},error=${err.message} WHERE ${key}`;
      return true;
    }
    yield* markSent(target, row);
    if (sendNow && !steer) yield* resume(target);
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
        if (op.action === "resume") {
          const current = yield* currentChat(active, target);
          if (current.active) return yield* new OpenClawError({ reason: "conflict" });
          yield* resume(target);
          return;
        }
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
          yield* currentChat(active, target);
          const pending = yield* rows(target);
          if (pending.length >= 100) return yield* new OpenClawError({ reason: "invalid" });
          const owned = yield* owner(target, id);
          const attachments = yield* claimOpenClawAttachments(owned, id, submitted).pipe(
            Effect.provideContext(claimContext),
          );
          yield* sql.withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO openclaw_chat_outbox(binding_id,agent_id,session_key,session_id,id,position,revision,text,attachments,reply_to,signature,state)
              VALUES(${target.bindingId},${target.agentId},${target.sessionKey},${target.sessionId},${id},${(pending.at(-1)?.position ?? 0) + 1},0,${op.text},${encode(attachments)},${op.replyToId ?? null},${signature},'queued')`;
              yield* resume(target);
            }),
          );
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
            if (row.state === "paused") yield* resume(target);
            else yield* sql`UPDATE openclaw_chat_outbox SET state='queued',error=NULL WHERE ${key}`;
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
  const stop = Effect.fn("OpenClawOutbox.stop")(function* (
    active: ActiveGateway,
    input: Stop & Target,
  ) {
    return yield* lock.withLock(
      outboxTargetKey(input),
      Effect.gen(function* () {
        const outcome = yield* Effect.result(
          Effect.tryPromise({
            try: () => active.operations.operate(input),
            catch: mapGatewayError,
          }),
        );
        const hold =
          outcome._tag === "Success"
            ? input.kind === "stopAll" || outcome.success.runId !== null
            : deliveryUnconfirmed(outcome.failure);
        if (hold)
          yield* sql`UPDATE openclaw_chat_outbox SET state='paused',revision=revision+1 WHERE ${where(input)} AND state='queued'`;
        if (outcome._tag === "Failure") return yield* outcome.failure;
        return outcome.success;
      }).pipe(Effect.uninterruptible),
    );
  });
  const send = Effect.fn("OpenClawOutbox.send")(function* (
    active: ActiveGateway,
    input: Send & Target,
  ) {
    return yield* lock.withLock(
      outboxTargetKey(input),
      Effect.gen(function* () {
        const [held] =
          yield* sql`SELECT 1 FROM openclaw_chat_outbox WHERE ${where(input)} AND state='paused' LIMIT 1`;
        const alreadyReceived = held
          ? yield* Effect.tryPromise({
              try: () => active.operations.receivedInput(input, input.requestId),
              catch: mapGatewayError,
            })
          : false;
        const receipt = yield* Effect.tryPromise({
          try: () => active.operations.operate(input),
          catch: mapGatewayError,
        });
        if (held && !alreadyReceived) yield* resume(input);
        return receipt;
      }),
    );
  });
  return { listing, change, targets, drain, stop, send };
});
