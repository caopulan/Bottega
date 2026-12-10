// @effect-diagnostics nodeBuiltinImport:off -- read the selected session's managed, read-only trajectory.
import * as NodeSqlite from "node:sqlite";
import type { TraceBlock } from "../../orchestration-v2/contextTraceData.ts";
import { antigravityManagedPath, antigravityProfileRoot } from "./AntigravityProfilePaths.ts";

export async function readAntigravityContextTrace(
  profile: string,
  session: string,
  userText: string,
): Promise<{ blocks: TraceBlock[]; userRequest: string } | null> {
  if (!/^[a-f\d-]{36}$/i.test(session) || !userText.trim()) return null;
  const root = await antigravityProfileRoot(profile);
  if (!root) return null;
  const file = await antigravityManagedPath(
    root,
    ["antigravity-acp", "conversations", session + ".db"],
    "file",
  );
  if (!file) return null;
  const db = new NodeSqlite.DatabaseSync(file.path, { readOnly: true });
  try {
    // A runtime can resume with its local turn counter reset. Match the submitted prompt only if unique.
    const rows = db
      .prepare(
        "SELECT substr(step_payload,1,262144) AS body FROM steps WHERE step_type=14 AND instr(step_payload,?)>0 LIMIT 2",
      )
      .all(Buffer.from(userText + "\n</user_request>"));
    if (rows.length !== 1 || !(rows[0]?.body instanceof Uint8Array)) return null;
    const body = Buffer.from(rows[0].body).toString("utf8");
    const start = body.indexOf("<bottega_instructions>");
    const end = body.indexOf("</bottega_instructions>\n\n<user_request>", start);
    const userEnd = body.indexOf(userText + "\n</user_request>", end);
    if (start < 0 || end <= start || userEnd < end) return null;
    const userStart = end + "</bottega_instructions>\n\n<user_request>\n".length;
    const userRequest = body.slice(userStart, userEnd + userText.length);
    if (
      userRequest !== userText &&
      !(
        userRequest.startsWith("Context handoff (") &&
        userRequest.endsWith("\n\nUser message:\n" + userText)
      )
    )
      return null;
    const blocks: TraceBlock[] = [
      {
        key: "agy:instructions",
        kind: "instructions",
        source: "native",
        title: "bottega_instructions",
        text: body.slice(start, end + "</bottega_instructions>".length),
        step: 1,
        phase: "input",
      },
    ];
    const after = userEnd + userText.length + "\n</user_request>".length;
    const runtime = body.indexOf("<runtime_info>", after),
      runtimeEnd = body.indexOf("</runtime_info>", runtime);
    if (runtime >= after && runtime - after < 64 && runtimeEnd > runtime)
      blocks.push({
        key: "agy:runtime",
        kind: "instructions",
        source: "native",
        title: "runtime_info",
        text: body.slice(runtime, runtimeEnd + "</runtime_info>".length),
        step: 1,
        phase: "input",
      });
    return { blocks, userRequest };
  } finally {
    db.close();
  }
}
