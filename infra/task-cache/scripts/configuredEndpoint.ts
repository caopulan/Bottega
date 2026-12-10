// @effect-diagnostics nodeBuiltinImport:off -- Cache setup runs before installing the workspace.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

export async function configuredEndpoint(root: string): Promise<string> {
  if (process.env.BOTTEGA_CACHE_SETUP_URL) return process.env.BOTTEGA_CACHE_SETUP_URL;
  const config = await NodeFSP.readFile(NodePath.join(root, ".task-cache.json"), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "{}";
      throw error;
    },
  );
  return JSON.parse(config).endpoint ?? "";
}
