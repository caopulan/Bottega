// @effect-diagnostics nodeBuiltinImport:off -- File handles use O_NOFOLLOW and bounded reads before publishing a same-directory atomic replacement.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { BotRequestError } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Cause from "effect/Cause";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

const isRequestError = Schema.is(BotRequestError);
export class BotWorkspaceIOError extends Schema.TaggedError<BotWorkspaceIOError>()(
  "BotWorkspaceIOError",
  { cause: Schema.Defect() },
) {}

const maxBytes = 128 * 1024;
const badSegment =
  /[\\/:*?"<>|\u0000-\u001f\u007f]|[. ]$|^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const plainText = /\.(?:md|markdown|txt)$/i;
export const digest = (text: string) => NodeCrypto.createHash("sha256").update(text).digest("hex");
export const folderStem = (name: string) =>
  Array.from(
    name
      .normalize("NFC")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, ""),
  )
    .slice(0, 28)
    .join("") || "bot";
export function topicStem(name: string) {
  const stem = folderStem(name.replace(/\.md$/i, ""));
  return badSegment.test(stem + ".md") ? "topic-" + stem : stem;
}
export function projectFolder(projectId: string) {
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(projectId)
    ? projectId
    : folderStem(projectId) + "-" + digest(projectId).slice(0, 20);
}
export function segments(relative: string) {
  if (!relative) return [];
  const parts = relative.split("/");
  if (
    relative.length > 768 ||
    parts.length > 24 ||
    parts.some(
      (name) =>
        !name || name.startsWith(".") || badSegment.test(name) || Buffer.byteLength(name) > 240,
    )
  )
    throw new BotRequestError({ reason: "workspace_path" });
  return parts;
}
const codeIs = (e: unknown, code: string) =>
  typeof e === "object" && e !== null && "code" in e && e.code === code;
export const io = <T>(run: () => Promise<T>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => {
      if (isRequestError(cause)) return cause;
      if (codeIs(cause, "ENOENT")) return new BotRequestError({ reason: "not_found" });
      if (codeIs(cause, "ELOOP") || codeIs(cause, "ENOTDIR"))
        return new BotRequestError({ reason: "workspace_path" });
      if (codeIs(cause, "EEXIST")) return new BotRequestError({ reason: "conflict" });
      return new BotWorkspaceIOError({ cause });
    },
  });
function absent(error: unknown): null {
  if (codeIs(error, "ENOENT")) return null;
  throw error;
}
async function directory(parent: string, name: string, create: boolean) {
  const target = NodePath.join(parent, name);
  let stat = await NodeFSP.lstat(target).catch(absent);
  if (!stat && create) {
    await NodeFSP.mkdir(target, { mode: 0o700 }).catch((err) => {
      if (!codeIs(err, "EEXIST")) throw err;
    });
    stat = await NodeFSP.lstat(target);
  }
  if (!stat) throw new BotRequestError({ reason: "not_found" });
  if (!stat.isDirectory()) throw new BotRequestError({ reason: "workspace_path" });
  return target;
}
export async function rootDirectory(baseDir: string, folder: string) {
  if (segments(folder).length !== 1) throw new BotRequestError({ reason: "workspace_path" });
  const parent = await directory(await NodeFSP.realpath(baseDir), "bots", true);
  return directory(parent, folder, true);
}
export async function subdirectory(root: string, relative: string, create = false) {
  let parent = root;
  for (const segment of segments(relative)) parent = await directory(parent, segment, create);
  return parent;
}
async function targetFile(root: string, relative: string, createParents = false) {
  const parts = segments(relative),
    name = parts.pop();
  if (!name || !plainText.test(name)) throw new BotRequestError({ reason: "workspace_file" });
  return NodePath.join(await subdirectory(root, parts.join("/"), createParents), name);
}
async function read(target: string): Promise<string | null> {
  const named = await NodeFSP.lstat(target).catch(absent);
  if (!named) return null;
  if (!named.isFile()) throw new BotRequestError({ reason: "workspace_path" });
  const file = await NodeFSP.open(
    target,
    NodeFS.constants.O_RDONLY |
      (NodeFS.constants.O_NOFOLLOW ?? 0) |
      (NodeFS.constants.O_NONBLOCK ?? 0),
  ).catch(absent);
  if (!file) return null;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes)
      throw new BotRequestError({ reason: "workspace_file" });
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const part = await file.read(buffer, length, buffer.length - length, length);
      if (!part.bytesRead) break;
      length += part.bytesRead;
    }
    if (length !== stat.size) throw new BotRequestError({ reason: "conflict" });
    const bytes = buffer.subarray(0, length);
    if (bytes.includes(0)) throw new BotRequestError({ reason: "workspace_file" });
    try {
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new BotRequestError({ reason: "workspace_file" });
    }
  } finally {
    await file.close();
  }
}
export async function documentStamp(root: string, relative: string) {
  const target = await targetFile(root, relative);
  const stat = await NodeFSP.lstat(target, { bigint: true }).catch(absent);
  if (!stat) return null;
  if (!stat.isFile()) throw new BotRequestError({ reason: "workspace_path" });
  return [stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join("/");
}
export async function readDocument(root: string, relative: string) {
  return read(await targetFile(root, relative));
}
export async function writeDocument(
  root: string,
  relative: string,
  body: string | null,
  expected: string | null,
) {
  if (body !== null && (Buffer.byteLength(body) > maxBytes || body.includes("\u0000")))
    throw new BotRequestError({ reason: "workspace_file" });
  const target = await targetFile(root, relative, body !== null);
  const verify = async () => {
    const old = await read(target);
    if ((old === null ? null : digest(old)) !== expected)
      throw new BotRequestError({ reason: "conflict" });
    return old;
  };
  if (body === null) {
    if ((await verify()) !== null) await NodeFSP.unlink(target);
    return;
  }
  const temp = NodePath.join(NodePath.dirname(target), ".t3-" + NodeCrypto.randomUUID());
  const file = await NodeFSP.open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(body);
      await file.sync();
    } finally {
      await file.close();
    }
    await verify();
    if (expected === null) await NodeFSP.link(temp, target);
    else await NodeFSP.rename(temp, target);
  } finally {
    await NodeFSP.rm(temp, { force: true });
  }
}
export async function seed(root: string, name: string, text: string) {
  const target = await targetFile(root, name);
  const stat = await NodeFSP.lstat(target).catch(absent);
  if (stat) {
    if (!stat.isFile()) throw new BotRequestError({ reason: "workspace_path" });
    return;
  }
  await writeDocument(root, name, text, null).catch((e) => {
    if (!codeIs(e, "EEXIST") && !(isRequestError(e) && e.reason === "conflict")) throw e;
  });
}
export async function list(root: string, relative: string) {
  const entries = await NodeFSP.readdir(await subdirectory(root, relative), {
    withFileTypes: true,
  });
  return entries
    .filter(
      (e) => !e.name.startsWith(".") && !badSegment.test(e.name) && (e.isFile() || e.isDirectory()),
    )
    .map((e) => ({
      name: e.name,
      kind: e.isDirectory() ? ("directory" as const) : ("file" as const),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
export function events(directory: string, name?: string) {
  return Stream.callback<void, BotWorkspaceIOError>(
    (queue) =>
      Effect.acquireRelease(
        Effect.try({
          try: () => {
            const watcher = NodeFS.watch(directory, { persistent: false }, (_, file) => {
              if (file === null || (!file.startsWith(".") && (!name || file === name)))
                Queue.offerUnsafe(queue, undefined);
            });
            watcher.on("error", (cause) =>
              Queue.failCauseUnsafe(queue, Cause.fail(new BotWorkspaceIOError({ cause }))),
            );
            watcher.on("close", () => Queue.endUnsafe(queue));
            Queue.offerUnsafe(queue, undefined);
            return watcher;
          },
          catch: (cause) => new BotWorkspaceIOError({ cause }),
        }),
        (watcher) => Effect.sync(() => watcher.close()),
      ),
    { bufferSize: 1, strategy: "sliding" },
  );
}
