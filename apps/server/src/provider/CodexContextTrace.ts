// @effect-diagnostics nodeBuiltinImport:off -- read only the byte range indexed for the selected native turn.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { estimateTextTokens } from "@renaissancemind/provider-core/server/handoffBudget";
import type { TraceBlock, TurnTrace } from "../orchestration-v2/contextTraceData.ts";

const MAX_BYTES = 12 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const frame = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.String,
      timestamp: Schema.optionalKey(Schema.String),
      payload: Schema.Record(Schema.String, Schema.Unknown),
    }),
  ),
);
const asObject = (v: unknown) => (Predicate.isObject(v) && !Array.isArray(v) ? v : undefined);
const stringValue = (v: unknown) => (typeof v === "string" ? v : "");
const count = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
function content(v: unknown): string {
  if (typeof v === "string") return v;
  if (!Array.isArray(v)) return "";
  return v
    .map((part) => {
      const block = asObject(part);
      return stringValue(block?.text) || (block?.type === "input_image" ? "[image]" : "");
    })
    .filter(Boolean)
    .join("\n");
}
function oneRow(file: string, query: string, ...values: string[]) {
  const db = new NodeSqlite.DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(query).get(...values);
  } finally {
    db.close();
  }
}
async function regularFile(root: string, name: string) {
  const path = NodePath.resolve(root, name);
  return (await NodeFSP.realpath(path).catch(() => null)) === path &&
    (await NodeFSP.stat(path)).isFile()
    ? path
    : null;
}

export interface CodexTraceTarget {
  nativeId: string;
  turnId: string;
  knownTurns: ReadonlySet<string>;
}
interface CodexTraceInput extends CodexTraceTarget {
  home: string;
  parent?: CodexTraceTarget | undefined;
}
export const readCodexContextTrace = (input: CodexTraceInput) => readTurn(input, MAX_BYTES);

async function readTurn(
  { home, nativeId, turnId, knownTurns, parent }: CodexTraceInput,
  budget: number,
  expectedEnd?: number,
): Promise<TurnTrace | null> {
  if (!UUID.test(nativeId) || !UUID.test(turnId)) return null;
  const root = await NodeFSP.realpath(home).catch(() => null);
  if (!root) return null;
  const state = await regularFile(root, "state_5.sqlite");
  const index = await regularFile(root, "thread_history_1.sqlite");
  if (!state || !index) return null;
  const file = oneRow(
    state,
    "SELECT rollout_path FROM threads WHERE id = ?",
    nativeId,
  )?.rollout_path;
  const span = oneRow(
    index,
    "SELECT rollout_byte_offset,rollout_end_byte_offset FROM thread_turns WHERE thread_id = ? AND turn_id = ?",
    nativeId,
    turnId,
  );
  if (typeof file !== "string" || !span || !NodePath.isAbsolute(file) || !file.endsWith(".jsonl"))
    return null;
  const relative = NodePath.relative(root, file);
  if (
    !/^(sessions|archived_sessions)[/\\]/.test(relative) ||
    !NodePath.basename(file).toLowerCase().includes(nativeId.toLowerCase()) ||
    !(await regularFile(root, relative))
  )
    return null;
  const start = count(span.rollout_byte_offset);
  const handle = await NodeFSP.open(file, "r");
  try {
    const size = (await handle.stat()).size;
    const end = count(span.rollout_end_byte_offset) ?? size;
    if (start === null || end <= start || end > size || end - start > budget) return null;
    if (expectedEnd !== undefined && end !== expectedEnd) return null;
    const bytes = Buffer.alloc(Math.min(end, budget));
    const from = end - bytes.length;
    const read = async (buffer: Buffer, position: number) => {
      let done = 0;
      while (done < buffer.length) {
        const n = (await handle.read(buffer, done, buffer.length - done, position + done))
          .bytesRead;
        if (!n) break;
        done += n;
      }
      return buffer.subarray(0, done);
    };
    const body = await read(bytes, from);
    const header = from === 0 ? body : await read(Buffer.alloc(Math.min(size, 512 * 1024)), 0);
    const nl = header.indexOf(10);
    if (nl < 0) return null;
    const meta = Option.getOrUndefined(frame(header.toString("utf8", 0, nl)));
    if (meta?.type !== "session_meta" || meta.payload.id !== nativeId) return null;
    const trace: TurnTrace = {
      blocks: [],
      reports: [],
      partial: from > 0 || Boolean(meta.payload.history_base),
    };
    const base = stringValue(
      asObject(meta.payload.base_instructions)?.text ?? meta.payload.base_instructions,
    );
    if (base)
      trace.blocks.push({
        key: "native:base",
        kind: "system",
        title: "base_instructions",
        text: null,
        estimatedTokens: estimateTextTokens(base),
        source: "native",
        step: 0,
        carried: true,
        phase: "input",
      });
    const inherited = asObject(meta.payload.history_base);
    if (
      parent &&
      inherited?.thread_id === parent.nativeId &&
      typeof inherited.end_byte_offset === "number" &&
      from === 0 &&
      budget > body.length
    ) {
      const previous = await readTurn(
        { home, ...parent },
        budget - body.length,
        inherited.end_byte_offset,
      );
      if (previous) {
        const cutoff = previous.blocks.findLastIndex((b) => b.kind === "compaction");
        for (const block of previous.blocks.slice(Math.max(cutoff, 0))) {
          if (block.key !== "native:base")
            trace.blocks.push({
              ...block,
              key: "parent:" + parent.nativeId + ":" + block.key,
              ...(block.callKey
                ? { callKey: "parent:" + parent.nativeId + ":" + block.callKey }
                : {}),
              step: 0,
              carried: true,
            });
        }
        trace.partial = previous.partial;
      }
    }
    let step = 1,
      position = from === 0 ? 0 : body.indexOf(10) + 1,
      matched = false;
    let priorTurn: string | null = null;
    const toolNames = new Map<string, string>();
    const calls = new Map<string, string>();
    while (position < body.length) {
      const next = body.indexOf(10, position);
      if (next < 0) {
        trace.partial = true;
        break;
      }
      const byte = from + position;
      const parsed = Option.getOrUndefined(frame(body.toString("utf8", position, next)));
      position = next + 1;
      if (!parsed) {
        trace.partial = true;
        continue;
      }
      const p = parsed.payload,
        carried = byte < start;
      const boundary =
        parsed.type === "turn_context" ||
        (parsed.type === "event_msg" && p.type === "task_started");
      if (boundary && typeof p.turn_id === "string") {
        if (!carried && p.turn_id !== turnId) break;
        priorTurn = p.turn_id;
        if (!carried) matched = true;
      }
      if (carried && (!priorTurn || !knownTurns.has(priorTurn))) {
        if (parsed.type === "response_item") trace.partial = true;
        continue;
      }
      if (parsed.type === "compacted") {
        if (carried) trace.blocks.splice(base ? 1 : 0);
        trace.blocks.push({
          key: "compact:" + byte,
          kind: "compaction",
          source: "native",
          title: "",
          text: null,
          step: carried ? 0 : step,
          carried,
          phase: "event",
        });
        trace.partial = true;
        continue;
      }
      if (parsed.type === "token_usage_record" && !carried && p.turn_id === turnId) {
        const usage = asObject(p.usage);
        const total = count(usage?.total_tokens);
        if (total !== null) {
          const time = Date.parse(parsed.timestamp ?? "");
          const cached = count(
            usage?.cached_input_tokens ?? asObject(usage?.input_tokens_details)?.cached_tokens,
          );
          trace.reports.push({
            ...(Number.isSafeInteger(time) && time >= 0 ? { time } : {}),
            ...(cached === null ? {} : { cachedTokens: cached }),
            step,
            usedTokens: total,
            inputTokens: count(usage?.input_tokens),
            outputTokens: count(usage?.output_tokens),
          });
          step++;
        }
        continue;
      }
      if (parsed.type !== "response_item") continue;
      let slot = 0;
      const add = (
        kind: TraceBlock["kind"],
        title: string,
        text: string | null,
        phase: TraceBlock["phase"],
        estimatedTokens?: number | null,
        callKey?: string,
      ) => {
        trace.blocks.push({
          key: "native:" + byte + ":" + slot++,
          kind,
          source: "native",
          title,
          text,
          step: carried ? 0 : step,
          carried,
          phase,
          ...(estimatedTokens === undefined ? {} : { estimatedTokens }),
          ...(callKey ? { callKey } : {}),
        });
      };
      switch (p.type) {
        case "message": {
          const text = content(p.content);
          if (p.role === "developer" || p.role === "system") {
            const tag =
              /^<((?:bottega|t3_code)_(?:orchestration_\d+|runtime|tools|workspace))>/.exec(
                text,
              )?.[1];
            add(
              "instructions",
              tag ?? String(p.role),
              tag ? text : null,
              "input",
              estimateTextTokens(text),
            );
          } else if (p.role === "user") {
            if (
              text.startsWith("# AGENTS.md instructions") ||
              text.trimStart().startsWith("<environment_context>")
            ) {
              add("instructions", "workspace context", null, "input", estimateTextTokens(text));
            } else if (/^\s*<skill>\s*<name>[^<]+<\/name>/.test(text)) {
              add("instructions", "skill", text, "input");
            } else if (text.startsWith("[Historical ")) {
              add("handoff", "", text, "input");
            } else add("user", "", text, "input");
          } else if (
            p.role === "assistant" &&
            (p.channel === "analysis" || p.phase === "analysis")
          ) {
            add("reasoning", "", null, "response");
          } else if (p.role === "assistant") {
            add("assistant", stringValue(p.phase), text, "response");
          }
          break;
        }
        case "additional_tools": {
          const schemaRow = (name: string, schema: unknown) =>
            add(
              "schemas",
              name,
              JSON.stringify(schema, null, 2),
              "input",
              estimateTextTokens(JSON.stringify(schema)),
            );
          for (const tool of Array.isArray(p.tools) ? p.tools : []) {
            const definition = asObject(tool);
            const name = stringValue(definition?.name);
            if (definition?.type === "namespace" && Array.isArray(definition.tools)) {
              const { tools, ...header } = definition;
              schemaRow(name, header);
              for (const child of tools)
                schemaRow(name + "." + stringValue(asObject(child)?.name), child);
            } else schemaRow(name, tool);
          }
          break;
        }
        case "reasoning":
          add(
            "reasoning",
            p.encrypted_content ? "encrypted_content" : "reasoning",
            null,
            "response",
          );
          break;
        case "custom_tool_call":
        case "function_call": {
          const name = stringValue(p.name);
          toolNames.set(stringValue(p.call_id), name);
          calls.set(stringValue(p.call_id), "native:" + byte + ":" + slot);
          add("call", name, stringValue(p.input ?? p.arguments), "response");
          break;
        }
        case "custom_tool_call_output":
        case "function_call_output":
          add(
            "result",
            toolNames.get(stringValue(p.call_id)) ?? "",
            content(p.output),
            "input",
            undefined,
            calls.get(stringValue(p.call_id)),
          );
          break;
        case "compaction":
        case "context_compaction":
          add("compaction", "", null, "event");
          break;
      }
    }
    return matched ? trace : null;
  } finally {
    await handle.close();
  }
}
