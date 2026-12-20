import type { OpenClawChatMessage } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import { GatewayTranscript, hookAnnouncementDigest, readHookReport } from "./transcript.ts";
import { flag, integer, read, text, type GatewayRequest } from "./wire.ts";

export const HookSession = Schema.Struct({
  key: Schema.String,
  agentId: text,
  sessionId: text,
  createdAt: integer,
  createdVia: text,
  archived: flag,
});
const SessionList = Schema.Struct({ sessions: Schema.Array(HookSession), hasMore: flag });
const Previews = Schema.Struct({
  previews: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      items: Schema.Array(Schema.Struct({ role: Schema.String, text: Schema.String })),
    }),
  ),
});
const History = Schema.Struct({
  ...GatewayTranscript.fields,
  sessionKey: Schema.String,
  sessionId: text,
  hasMore: flag,
  totalMessages: integer,
  olderCursor: text,
});
type Job = { key: string; sessionId: string; createdAt: number };
type Report = ReturnType<typeof readHookReport>;
const relayName = /^Hook (?:T3|Bottega) \/ ([^\r\n]{1,115}?): (?=\S)/u;
const lookbackMs = 5 * 60_000;
const maxLookups = 6;
const normalize = (s: string) => s.replace(/\s+/gu, " ").trim();

export function makeHookReports(request: GatewayRequest) {
  const jobs = new Map<string, Job>();
  const receipts = new Map<string, Promise<Report | undefined>>();
  const checked = new Set<string>();
  const narrowed = new Map<string, readonly Job[]>();
  function observeSession(row: typeof HookSession.Type) {
    if (!row.key.includes(":cron:")) return;
    if (row.archived) jobs.delete(row.key);
    else if (row.createdVia === "cron" && row.sessionId && row.createdAt) {
      if (jobs.get(row.key)?.sessionId === row.sessionId) return;
      jobs.set(row.key, { key: row.key, sessionId: row.sessionId, createdAt: row.createdAt });
      if (jobs.size > 1024) {
        const recent = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 768);
        jobs.clear();
        for (const job of recent) jobs.set(job.key, job);
      }
    }
  }

  async function readReport(agentId: string, job: Job) {
    const window = async (offset?: number) => {
      const page = read(
        History,
        await request("chat.history", {
          agentId,
          sessionKey: job.key,
          limit: 2,
          ...(offset !== undefined && { offset }),
          maxBytes: 48_000,
          maxChars: 24_000,
          toolResultMaxChars: 128,
        }),
      );
      return page.sessionKey === job.key &&
        page.sessionId === job.sessionId &&
        page.sessionInfo?.key === job.key
        ? page
        : null;
    };
    const last = await window();
    if (!last) return null;
    if (!last.hasMore && !last.olderCursor) return readHookReport(last);
    if (!last.totalMessages || last.totalMessages <= 2) return null;
    const first = await window(last.totalMessages - 2);
    if (!first || first.hasMore || first.olderCursor || first.totalMessages !== last.totalMessages)
      return null;
    const final = last.messages.at(-1);
    return final ? readHookReport(first, final) : null;
  }

  const jobId = (job: Job) => JSON.stringify([job.key, job.sessionId]);
  function lookup(agentId: string, job: Job) {
    const id = jobId(job);
    const existing = receipts.get(id);
    if (existing) return existing;
    const result = readReport(agentId, job).catch(() => {
      receipts.delete(id);
      return undefined;
    });
    if (receipts.size >= 128) receipts.delete(receipts.keys().next().value!);
    receipts.set(id, result);
    return result;
  }

  async function narrow(possible: Job[], message: OpenClawChatMessage) {
    if (possible.length > 24) return [];
    const key = JSON.stringify([
      message.id,
      message.at,
      hookAnnouncementDigest(message.text),
      possible.map(jobId),
    ]);
    const known = narrowed.get(key);
    if (known) return known;
    const preview = await request("sessions.preview", {
      keys: possible.map((j) => j.key),
      limit: 2,
      maxChars: 192,
    })
      .then((raw) => read(Previews, raw))
      .catch(() => null);
    if (
      !preview ||
      preview.previews.length !== possible.length ||
      possible.some((job) => !preview.previews.some((p) => p.key === job.key && p.items.length))
    )
      return [];
    const text = normalize(message.text);
    const selected = possible.filter((j) => {
      const last = preview.previews.find((p) => p.key === j.key)?.items.at(-1);
      return last?.role === "assistant" && text.includes(normalize(last.text).slice(0, 64));
    });
    if (narrowed.size >= 64) narrowed.delete(narrowed.keys().next().value!);
    narrowed.set(key, selected);
    return selected;
  }

  // Hook fallback announcements carry the sender and summary but lose the original thread envelope.
  async function present(agentId: string, messages: OpenClawChatMessage[]) {
    const relays = messages.filter(
      (m) =>
        m.origin?.kind === "gateway" &&
        m.origin.event === "webhook" &&
        m.origin.tool === "hook" &&
        !m.truncated &&
        relayName.test(m.text) &&
        (!m.presentation ||
          (m.presentation.kind === "content" &&
            m.presentation.parts.length === 1 &&
            m.presentation.parts[0]?.type === "text")),
    );
    if (!relays.length) return messages;
    const prefix = "agent:" + agentId + ":cron:";
    const candidates = (at: number) =>
      [...jobs.values()].filter(
        (j) => j.key.startsWith(prefix) && at >= j.createdAt && at - j.createdAt <= lookbackMs,
      );
    const missing = relays.filter(
      (m) =>
        m.at &&
        m.text.length - relayName.exec(m.text)![0].length >= 12 &&
        !checked.has(prefix + m.at) &&
        !candidates(m.at).length,
    );
    if (missing.length) {
      // A direct chat can be opened before the shared directory snapshot arrives.
      try {
        const page = read(
          SessionList,
          await request("sessions.list", {
            source: "agent-roster",
            agentId,
            search: prefix,
            rowMode: "compact",
            limit: 64,
            archived: false,
          }),
        );
        for (const m of missing) {
          if (checked.size >= 128) checked.delete(checked.values().next().value!);
          checked.add(prefix + m.at);
        }
        for (const row of page.sessions)
          if ((!row.agentId || row.agentId === agentId) && row.key.startsWith(prefix))
            observeSession(row);
      } catch {
        // The report is still readable when the operator cannot list the originating jobs.
      }
    }
    const replacements = new Map<OpenClawChatMessage, OpenClawChatMessage>();
    let remaining = maxLookups;
    let previewBudget = 2;
    for (const message of relays.toReversed()) {
      if (message.origin?.kind !== "gateway") continue;
      const header = relayName.exec(message.text)!;
      const candidatesAtTime = candidates(message.at);
      let possible = message.text.length - header[0].length >= 12 ? candidatesAtTime : [];
      if (possible.length > maxLookups) {
        possible = previewBudget > 0 ? [...(await narrow(possible, message))] : [];
        previewBudget--;
      }
      const cost = possible.filter((job) => !receipts.has(jobId(job))).length;
      const verify = cost <= remaining && possible.length <= maxLookups;
      const summaries = verify
        ? await Promise.all(possible.map((job) => lookup(agentId, job)))
        : [];
      if (verify) remaining -= cost;
      const digest = hookAnnouncementDigest(message.text);
      const matches = summaries.filter(
        (r) => r && r.at <= message.at && message.at - r.at <= 30_000 && r.digest === digest,
      );
      const report = matches.length === 1 && !summaries.includes(undefined) ? matches[0] : null;
      const body = message.text.slice(report?.prefixLength ?? header[0].length);
      replacements.set(message, {
        ...message,
        origin: report?.origin ?? { ...message.origin, event: "session" },
        senderLabel: report?.origin.sender ?? header[1]!,
        text: body,
        presentation: { kind: "content", parts: [{ type: "text", text: body }] },
      });
    }
    return messages.map((m) => replacements.get(m) ?? m);
  }
  return { observeSession, present };
}
