import { expect, it } from "@effect/vitest";
import { makeConversations } from "./conversations.ts";

const target = { bindingId: "binding", agentId: "main", sessionKey: "agent:main:main" };
const at = 1_800_000_000_000;
const summary = "Weather service enabled. The new forecast is available.";
const provenance = { kind: "internal_system", sourceTool: "hook" };
const relay = { role: "user", content: "Hook T3 / Weather: " + summary, timestamp: at, provenance };
const session = {
  key: "agent:main:cron:job",
  sessionId: "native-job",
  agentId: "main",
  createdVia: "cron",
  classification: "cron",
  createdActor: { type: "system" },
  systemSent: true,
  createdAt: at - 40_000,
};
function report(job: typeof session, reply = summary) {
  return {
    sessionKey: job.key,
    sessionId: job.sessionId,
    sessionInfo: job,
    hasMore: false,
    messages: [
      {
        role: "user",
        __openclaw: { seq: 1 },
        timestamp: job.createdAt,
        content: [
          "Job ID: " + job.key.split(":")[3] + " | Received: Sunday",
          '<<<EXTERNAL_UNTRUSTED_CONTENT id="ab12">>>',
          "Source: Webhook",
          "Task: T3 / Weather",
          "---",
          "收到来自 T3 会话的通知，请用简洁中文转达或跟进处理：",
          "",
          "原始报告",
          "",
          "状态：已完成（completed）",
          "来自：T3 / Weather",
          "线程 ID：worker",
          "线程链接：https://bottega.renaissancemind.ai/threads/peer/worker",
          '<<<END_EXTERNAL_UNTRUSTED_CONTENT id="ab12">>>',
        ].join("\n"),
      },
      { role: "assistant", __openclaw: { seq: 2 }, content: reply, timestamp: at - 1_000 },
    ],
  };
}

function scenario(
  options: {
    messages?: unknown[];
    jobs?: (typeof session)[];
    load?: (job: typeof session) => unknown;
  } = {},
) {
  const calls: string[] = [];
  const jobs = options.jobs ?? [session];
  const conversations = makeConversations(
    async (method, input) => {
      calls.push(method);
      if (method === "sessions.list") return { sessions: jobs, hasMore: false };
      if (method !== "chat.history") throw new Error("unexpected gateway call");
      if (input.sessionKey === target.sessionKey)
        return {
          sessionKey: target.sessionKey,
          sessionId: "chat",
          messages: options.messages ?? [relay],
        };
      const job = jobs.find((s) => s.key === input.sessionKey);
      if (!job) throw new Error("unknown session");
      return options.load ? options.load(job) : report(job);
    },
    () => ["operator.read"],
  );
  return { calls, chat: async () => (await conversations.chat(target, false)).messages };
}

it("restores the project source of a verifiable Hook relay, keeps its actual summary, and reuses the result", async () => {
  const { chat, calls } = scenario();
  const [row] = await chat();
  expect(row).toMatchObject({
    role: "system",
    text: summary,
    senderLabel: "Weather",
    origin: {
      kind: "t3-notification",
      sender: "Weather",
      status: "completed",
      thread: { environmentId: "peer", threadId: "worker" },
    },
    presentation: { kind: "content", parts: [{ type: "text", text: summary }] },
  });
  expect((await chat())[0]).toEqual(row);
  expect(calls).toEqual(["chat.history", "sessions.list", "chat.history", "chat.history"]);
});

it("never follows a quoted Hook or an unrelated webhook", async () => {
  const { chat, calls } = scenario({
    messages: [
      { ...relay, provenance: undefined },
      { ...relay, content: "Hook Mailbridge: " + summary },
      { ...relay, provenance: { kind: "external_user", sourceTool: "hook" } },
    ],
  });
  const rows = await chat();
  expect(rows.map((r) => r.origin?.kind)).toEqual([undefined, "gateway", undefined]);
  expect(calls).toEqual(["chat.history"]);
});

it("leaves sender-only reports unlinked on mismatch, duplicate, untrusted source or unavailable history", async () => {
  for (const options of [
    { load: () => report(session, "Changed response") },
    { jobs: [session, { ...session, key: "agent:main:cron:other", sessionId: "other" }] },
    { jobs: [{ ...session, createdAt: at - 3_600_000 }] },
    { jobs: [{ ...session, key: "agent:other:cron:job", agentId: "other" }] },
    { load: () => ({ ...report(session), sessionId: "replacement" }) },
    { load: () => ({ ...report(session), sessionInfo: { ...session, systemSent: false } }) },
    {
      load: () => {
        throw new Error("no access");
      },
    },
  ]) {
    const [row] = await scenario(options).chat();
    expect(row).toMatchObject({
      origin: { kind: "gateway", event: "session" },
      senderLabel: "Weather",
      text: summary,
    });
    expect(row?.origin).not.toHaveProperty("thread");
  }
});

it("reads only the edges of a long Hook job and checks that both belong to the same run", async () => {
  for (const sameRun of [true, false]) {
    const initial = report(session);
    const [user, reply] = initial.messages;
    const offsets: unknown[] = [];
    const conversations = makeConversations(
      async (method, input) => {
        expect(method).toBe("chat.history");
        if (input.sessionKey === target.sessionKey)
          return { sessionKey: target.sessionKey, sessionId: "chat", messages: [relay] };
        offsets.push(input.offset);
        expect(input.limit).toBe(2);
        return input.offset === 78
          ? {
              ...initial,
              totalMessages: 80,
              messages: [user, { role: "assistant", __openclaw: { seq: 2, runId: "run" } }],
            }
          : {
              ...initial,
              totalMessages: 80,
              hasMore: true,
              olderCursor: "cursor",
              messages: [
                { role: "toolResult", __openclaw: { seq: 79 } },
                { ...reply, __openclaw: { seq: 80, runId: sameRun ? "run" : "other" } },
              ],
            };
      },
      () => ["operator.read"],
    );
    conversations.observeHookSession(session);
    expect((await conversations.chat(target, false)).messages[0]?.origin?.kind).toBe(
      sameRun ? "t3-notification" : "gateway",
    );
    expect(offsets).toEqual([undefined, 78]);
  }
});

it("uses a bounded preview only to narrow dense histories and verifies the full reply before linking", async () => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    ...session,
    key: "agent:main:cron:job" + i,
    sessionId: "native-" + i,
  }));
  const chosen = jobs[7]!;
  for (const match of [true, false]) {
    const reads: string[] = [];
    const conversations = makeConversations(
      async (method, params) => {
        if (method === "sessions.preview") {
          expect(params.keys).toHaveLength(jobs.length);
          return {
            previews: jobs.map((j) => ({
              key: j.key,
              items: [{ role: "assistant", text: j === chosen ? summary : "Another operation" }],
            })),
          };
        }
        if (method === "chat.history" && params.sessionKey === target.sessionKey)
          return { sessionKey: target.sessionKey, sessionId: "chat", messages: [relay] };
        if (method !== "chat.history") throw new Error("unexpected gateway call");
        reads.push(String(params.sessionKey));
        return report(chosen, match ? summary : summary + " Extra.");
      },
      () => ["operator.read"],
    );
    for (const j of jobs) conversations.observeHookSession(j);
    expect((await conversations.chat(target, false)).messages[0]?.origin?.kind).toBe(
      match ? "t3-notification" : "gateway",
    );
    expect(reads).toEqual([chosen.key]);
  }
});

it("preserves a verified title with a separator and never guesses a link for a generic confirmation", async () => {
  const ambiguous = { ...relay, content: "Hook T3 / Build: Weather: " + summary };
  const { chat } = scenario({
    messages: [ambiguous],
    load: () => {
      const job = report(session);
      return {
        ...job,
        messages: job.messages.map((m) => ({
          ...m,
          content: m.content.replaceAll("T3 / Weather", "T3 / Build: Weather"),
        })),
      };
    },
  });
  expect((await chat())[0]).toMatchObject({
    text: summary,
    senderLabel: "Build: Weather",
    origin: { kind: "t3-notification" },
  });
  const generic = scenario({ messages: [{ ...relay, content: "Hook T3 / Weather: ok" }] });
  expect((await generic.chat())[0]).toMatchObject({
    text: "ok",
    senderLabel: "Weather",
    origin: { kind: "gateway", event: "session" },
  });
  expect(generic.calls).toEqual(["chat.history"]);
});

it("recognizes only OpenClaw's exact long summary boundary, including a split surrogate pair", async () => {
  for (const prefix of ["a".repeat(2000), "a".repeat(1999)]) {
    const reply = prefix + "😀 and more";
    for (const announced of [prefix + "…", prefix.slice(1) + "…"]) {
      const [row] = await scenario({
        messages: [{ ...relay, content: "Hook T3 / Weather: " + announced }],
        load: () => report(session, reply),
      }).chat();
      expect(row?.text).toBe(announced);
      expect(row?.origin?.kind).toBe(announced === prefix + "…" ? "t3-notification" : "gateway");
    }
  }
});
