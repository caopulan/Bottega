import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const safeId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/;

export async function readShowAiLibrary(stateDir: string, projectId?: string) {
  if (projectId !== undefined && !safeId.test(projectId)) throw new Error("Invalid ShowAI project");
  const config: { readonly node?: unknown; readonly cli?: unknown; readonly home?: unknown } =
    JSON.parse(await readFile(join(stateDir, "showai-local.json"), "utf8"));
  if (
    typeof config.node !== "string" ||
    !isAbsolute(config.node) ||
    typeof config.cli !== "string" ||
    !isAbsolute(config.cli)
  ) {
    throw new Error("Configure a local ShowAI CLI first");
  }
  const command =
    projectId === undefined ? ["projects", "list"] : ["pages", "list", "--project", projectId];
  const { stdout } = await run(config.node, [config.cli, ...command, "--json"], {
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      ...(typeof config.home === "string" ? { SHOWAI_HOME: config.home } : {}),
    },
  });
  const result: unknown = JSON.parse(stdout);
  if (!result || typeof result !== "object" || !("data" in result) || !Array.isArray(result.data)) {
    throw new Error("The local ShowAI library could not be read");
  }
  const items = (result.data as unknown[]).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Readonly<Record<string, unknown>>;
    const label = projectId === undefined ? record.name : record.title;
    if (
      record.archived ||
      typeof record.id !== "string" ||
      !safeId.test(record.id) ||
      typeof label !== "string"
    )
      return [];
    return [{ id: record.id, title: label }];
  });
  return { items };
}
