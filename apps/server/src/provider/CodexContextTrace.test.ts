// @effect-diagnostics nodeBuiltinImport:off -- exercise native SQLite indexes and rollout byte offsets on disk.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { it, expect } from "vite-plus/test";
import { contextTimeline } from "../orchestration-v2/contextTraceData.ts";
import { readCodexContextTrace } from "./CodexContextTrace.ts";

it("bounds each request to its linked native turns and keeps opaque reasoning and instructions out of text", async () => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-context-index-"));
  await using _cleanup = {
    [Symbol.asyncDispose]: () => NodeFSP.rm(root, { recursive: true, force: true }),
  };
  const session = "00000000-0000-4000-a000-000000000001",
    turn = "00000000-0000-4000-a000-000000000002",
    foreign = "00000000-0000-4000-a000-000000000003",
    later = "00000000-0000-4000-a000-000000000004";
  const file = NodePath.join(await NodeFSP.realpath(root), "sessions", session + ".jsonl");
  await NodeFSP.mkdir(NodePath.dirname(file));
  const frame = (type: string, payload: object) => JSON.stringify({ type, payload }) + "\n";
  const message = (role: string, text: string) =>
    frame("response_item", { type: "message", role, content: [{ type: "input_text", text }] });
  const head =
    frame("session_meta", { id: session, base_instructions: { text: "native base" } }) +
    frame("turn_context", { turn_id: foreign }) +
    message("user", "another run's input");
  const body =
    frame("event_msg", { type: "task_started", turn_id: turn }) +
    frame("turn_context", { turn_id: turn }) +
    message("developer", "private setup") +
    message("developer", "<bottega_runtime>runtime details</bottega_runtime>") +
    message("developer", "<t3_code_tools>legacy tools</t3_code_tools>") +
    message("user", "<skill><name>fixture</name>instructions</skill>") +
    message("user", "read a file") +
    frame("response_item", {
      type: "custom_tool_call",
      name: "exec",
      input: "cat config",
      call_id: "r",
    }) +
    frame("token_usage_record", {
      turn_id: turn,
      usage: { total_tokens: 100, input_tokens: 90, output_tokens: 10 },
    }) +
    frame("response_item", {
      type: "custom_tool_call_output",
      call_id: "r",
      output: "mode = simulation",
    }) +
    frame("response_item", { type: "reasoning", encrypted_content: "opaque-test-value" }) +
    message("assistant", "simulation") +
    frame("token_usage_record", {
      turn_id: turn,
      usage: { total_tokens: 130, input_tokens: 125, cached_input_tokens: 60, output_tokens: 5 },
    });
  await NodeFSP.writeFile(
    file,
    head +
      body +
      frame("event_msg", { type: "task_started", turn_id: later }) +
      message("user", "later turn"),
  );
  const state = new NodeSqlite.DatabaseSync(NodePath.join(root, "state_5.sqlite"));
  state.exec("CREATE TABLE threads(id TEXT,rollout_path TEXT)");
  state.prepare("INSERT INTO threads VALUES(?,?)").run(session, file);
  state.close();
  const index = new NodeSqlite.DatabaseSync(NodePath.join(root, "thread_history_1.sqlite"));
  index.exec(
    "CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_byte_offset INTEGER,rollout_end_byte_offset INTEGER)",
  );
  index
    .prepare("INSERT INTO thread_turns VALUES(?,?,?,NULL)")
    .run(session, turn, Buffer.byteLength(head));
  index.close();
  const trace = await readCodexContextTrace({
    home: root,
    nativeId: session,
    turnId: turn,
    knownTurns: new Set([turn]),
  });
  expect(trace?.reports.map((r) => r.usedTokens)).toEqual([100, 130]);
  expect(trace?.blocks.find((b) => b.kind === "result")).toMatchObject({
    step: 2,
    phase: "input",
    text: "mode = simulation",
  });
  expect(trace?.blocks.find((b) => b.title === "bottega_runtime")).toMatchObject({
    kind: "instructions",
    text: "<bottega_runtime>runtime details</bottega_runtime>",
  });
  expect(trace?.blocks.find((b) => b.title === "t3_code_tools")).toMatchObject({
    kind: "instructions",
    text: "<t3_code_tools>legacy tools</t3_code_tools>",
  });
  expect(trace?.blocks.find((b) => b.kind === "reasoning")).toMatchObject({ step: 2, text: null });
  if (!trace) throw new Error("Expected native context");
  const { points, bands } = contextTimeline(trace);
  expect(points.map((p) => p.step)).toEqual([1, 2]);
  expect(points[0]?.tokens.skill).toBeGreaterThan(0);
  expect(points[0]?.tokens.result).toBeUndefined();
  expect(points[0]?.tokens.call).toBeUndefined();
  expect(points[1]).toMatchObject({ input: 125, output: 5, cache: 60 });
  expect(points[1]?.tokens.result).toBeGreaterThan(0);
  const call = bands.find((b) => b.kind === "call");
  expect(call?.start).toBe(2);
  expect(trace.blocks.find((b) => b.kind === "result")?.callKey).toBe(call?.key);
  const text = trace?.blocks.map((b) => b.text).join("\n");
  for (const hidden of [
    "native base",
    "private setup",
    "opaque-test-value",
    "another run's input",
    "later turn",
  ])
    expect(text).not.toContain(hidden);
});
