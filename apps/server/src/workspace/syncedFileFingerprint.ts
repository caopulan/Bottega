// @effect-diagnostics nodeBuiltinImport:off -- fstat and no-follow opens bind hashes to the actual file descriptor.
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES,
  type FilesystemFingerprintInput,
  type FilesystemFingerprintResult,
  type OfficeLockInfo,
  type SyncedFileUnmappedReason,
} from "@renaissancemind/contracts";

export const HASH_CHUNK_BYTES = 256 * 1024;
const openFlags =
  NodeFS.constants.O_RDONLY |
  (NodeFS.constants.O_NOFOLLOW ?? 0) |
  (NodeFS.constants.O_NONBLOCK ?? 0);
const reservedDevice = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/iu;
export const validSyncSegment = (
  s: string,
  windows = HostProcess.Platform.defaultValue() === "win32",
) =>
  s.length > 0 &&
  s.length <= 255 &&
  s !== "." &&
  s !== ".." &&
  s.toLowerCase() !== ".git" &&
  !/[\x00-\x1f/:<>"|?*]/u.test(s) &&
  !/[. ]$/u.test(s) &&
  !reservedDevice.test(s) &&
  (!windows || !s.includes("\\"));

const withinRoot = (root: string, candidate: string) => {
  const relative = NodePath.relative(root, candidate);
  return (
    relative !== ".." && !relative.startsWith(".." + NodePath.sep) && !NodePath.isAbsolute(relative)
  );
};
const missing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";
const unmapped = (reason: SyncedFileUnmappedReason) => ({ kind: "unmapped", reason }) as const;
function version(stat: NodeFS.BigIntStats) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.mode].join("/");
}

export function matchMemberName(
  names: readonly string[],
  segment: string,
): { name: string } | MappingFailure {
  if (names.includes(segment)) return { name: segment };
  const fold = (s: string) => s.normalize("NFC").toLowerCase();
  const folded = fold(segment);
  const matches = names.filter((s) => fold(s) === folded);
  if (matches.length > 1) return unmapped("ambiguous_name");
  return matches[0] === undefined ? ({ kind: "missing" } as const) : { name: matches[0] };
}

async function officeLock(filePath: string): Promise<OfficeLockInfo> {
  const name = NodePath.basename(filePath);
  if (!/\.(?:doc[xm]?|xls[xmb]?|ppt[xm]?|od[tsfp])$/iu.test(name)) return { status: "none" };
  const points = Array.from(name);
  const candidates = [
    "~$" + name,
    ...(/^\.doc[xm]?$/iu.test(NodePath.extname(name))
      ? [1, 2].map((count) => "~$" + points.slice(count).join(""))
      : []),
    ".~lock." + name + "#",
  ];
  let status: "none" | "unknown" = "none";
  for (const candidate of candidates) {
    try {
      await NodeFSP.lstat(NodePath.join(NodePath.dirname(filePath), candidate));
      return { status: "detected", lockFileName: candidate };
    } catch (error) {
      if (!missing(error)) status = "unknown";
    }
  }
  return { status };
}

// A submodule also has a gitfile. Its private Git directory has no commondir pointer.
async function linkedCheckout(directory: string): Promise<boolean> {
  const gitfile = NodePath.join(directory, ".git");
  const stat = await NodeFSP.lstat(gitfile).catch((error) => {
    if (missing(error)) return null;
    throw error;
  });
  if (!stat || stat.isDirectory()) return false;
  if (!stat.isFile() || stat.size > 4096) return true;
  const handle = await NodeFSP.open(gitfile, openFlags);
  let text: string;
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    text = buffer.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
  const target = /^gitdir: ([^\r\n]+)\r?\n?$/u.exec(text)?.[1];
  if (!target) return true;
  const gitdir = NodePath.resolve(directory, target);
  if (
    HostProcess.Platform.defaultValue() === "win32" &&
    gitdir.startsWith("\\\\") &&
    NodePath.parse(gitdir).root.toLowerCase() !== NodePath.parse(directory).root.toLowerCase()
  )
    return true;
  if (NodePath.basename(NodePath.dirname(gitdir)).toLowerCase() === "worktrees") return true;
  const metadata = await NodeFSP.stat(gitdir).catch((error) => {
    if (missing(error)) return null;
    throw error;
  });
  if (!metadata?.isDirectory()) return true;
  return await NodeFSP.lstat(NodePath.join(gitdir, "commondir")).then(
    () => true,
    (error) => {
      if (missing(error)) return false;
      throw error;
    },
  );
}

export interface FingerprintWorkspace {
  readonly workspaceRoot: string;
  readonly cwd: string;
  readonly trackedFolders: ReadonlyArray<{ readonly path: string }>;
  readonly stateDir: string;
}
type Mapped = { path: string; segments: readonly string[]; stat: NodeFS.BigIntStats };
type MappingFailure = Extract<FilesystemFingerprintResult, { kind: "missing" | "unmapped" }>;
export async function mapSyncFile(
  workspace: FingerprintWorkspace,
  target: FilesystemFingerprintInput["target"],
): Promise<Mapped | MappingFailure> {
  const root = workspace.workspaceRoot;
  if (!NodePath.isAbsolute(root) || root.includes("\0") || /^[\\\\/]{2}[?.][\\\\/]/u.test(root))
    return unmapped("outside_root");
  let segments: ReadonlyArray<string>;
  const outside = (value: string) =>
    unmapped(
      workspace.trackedFolders.some((folder) => withinRoot(folder.path, value))
        ? "tracked_folder"
        : "outside_root",
    );
  if (target.kind === "source") {
    if (!NodePath.isAbsolute(workspace.cwd) || !withinRoot(root, workspace.cwd))
      return outside(workspace.cwd);
    const cwdSegments = NodePath.relative(root, workspace.cwd).split(NodePath.sep).filter(Boolean);
    if (cwdSegments.some((segment) => !validSyncSegment(segment)))
      return unmapped("invalid_segment");
    const value = target.path;
    if (
      value.includes("\0") ||
      (HostProcess.Platform.defaultValue() !== "win32" &&
        NodePath.win32.isAbsolute(value) &&
        !NodePath.isAbsolute(value)) ||
      (HostProcess.Platform.defaultValue() === "win32" &&
        (/^[\\/]{2}[?.][\\/]/u.test(value) || /^[a-z]:(?![\\/])/iu.test(value)))
    )
      return unmapped("invalid_segment");
    if (
      value
        .split(HostProcess.Platform.defaultValue() === "win32" ? /[\\/]/u : "/")
        .some((s) => s === ".." || s.toLowerCase() === ".git")
    )
      return unmapped("invalid_segment");
    const full = NodePath.resolve(workspace.cwd, value);
    if (!withinRoot(root, full)) return outside(full);
    segments = NodePath.relative(root, full).split(NodePath.sep);
  } else segments = target.segments;
  if (!segments.length || segments.some((s) => !validSyncSegment(s)))
    return unmapped("invalid_segment");
  const candidate = NodePath.join(root, ...segments);
  if (withinRoot(workspace.stateDir, candidate) || withinRoot("/dev/fd", candidate))
    return unmapped("outside_root");
  try {
    const realRoot = await NodeFSP.realpath(root);
    if (NodePath.relative(realRoot, root) !== "") return unmapped("symlink");
    for (let parent = root; ; parent = NodePath.dirname(parent)) {
      if (await linkedCheckout(parent)) return unmapped("worktree");
      if (NodePath.dirname(parent) === parent) break;
    }
    // Even an absolute file inside the project cannot borrow an unrelated draft checkout's cwd.
    let cwdParent = root;
    for (const piece of NodePath.relative(root, workspace.cwd)
      .split(NodePath.sep)
      .filter(Boolean)) {
      cwdParent = NodePath.join(cwdParent, piece);
      if ((await NodeFSP.lstat(cwdParent)).isSymbolicLink()) return unmapped("symlink");
      if (await linkedCheckout(cwdParent)) return unmapped("worktree");
    }
    const mapped: string[] = [];
    let current = root;
    for (const segment of segments) {
      const selected = matchMemberName(await NodeFSP.readdir(current), segment);
      if ("kind" in selected)
        return selected.kind === "missing" ? { kind: "missing", segments } : selected;
      current = NodePath.join(current, selected.name);
      mapped.push(selected.name);
      const stat = await NodeFSP.lstat(current, { bigint: true });
      if (stat.isSymbolicLink()) return unmapped("symlink");
      if (mapped.length === segments.length) {
        if (!stat.isFile()) return unmapped("not_file");
        if (NodePath.relative(await NodeFSP.realpath(current), current) !== "")
          return unmapped("symlink");
        return { path: current, segments: mapped, stat };
      }
      if (!stat.isDirectory()) return unmapped("not_file");
      if (await linkedCheckout(current)) return unmapped("worktree");
    }
    return unmapped("not_file");
  } catch (error) {
    return missing(error) ? { kind: "missing", segments } : unmapped("storage_unavailable");
  }
}

export function unsafeToLaunch(filePath: string, mode: bigint, header: Uint8Array): boolean {
  if (
    filePath.split(NodePath.sep).some((s) => s.toLowerCase().endsWith(".app")) ||
    (HostProcess.Platform.defaultValue() !== "win32" && (mode & 0o111n) !== 0n)
  )
    return true;
  const magic = Buffer.from(header).toString("hex");
  if (
    /^(?:2321|4d5a|7f454c46|feedface|cefaedfe|feedfacf|cffaedfe|cafebabe|bebafeca|cafebabf|bfbafeca|4c00000001140200)/u.test(
      magic,
    )
  )
    return true;
  return !/\.(?:txt|md|rst|log|json|ya?ml|toml|csv|tsv|xml|pdf|rtf|docx?|xlsx?|pptx?|od[tsfp]|png|jpe?g|gif|bmp|tiff?|webp|avif|heic|mp[34]|m4[av]|wav|flac|ogg|mov|webm|epub|tex|css|c|cc|cpp|h|hpp|rs|go|java|swift|sql)$/iu.test(
    filePath,
  );
}

export interface VerifiedDigest {
  path: string;
  digest: string;
  fileVersion: string;
  unsafe: boolean;
}
export async function matchesVerifiedFile(
  filePath: string,
  expectedVersion: string,
): Promise<boolean> {
  const current = await NodeFSP.lstat(filePath, { bigint: true }).catch((error) => {
    if (missing(error)) return null;
    throw error;
  });
  return (
    current !== null &&
    current.isFile() &&
    version(current) === expectedVersion &&
    NodePath.relative(await NodeFSP.realpath(filePath), filePath) === ""
  );
}

export type FingerprintObservation = {
  result: FilesystemFingerprintResult;
  verified?: VerifiedDigest;
};

export async function observeFile(
  mapped: Mapped,
  read: FilesystemFingerprintInput["read"],
  issue: (verified: VerifiedDigest) => string,
  observedAtMs: number,
): Promise<FingerprintObservation> {
  const { stat, segments } = mapped;
  const sizeBytes = Number(stat.size);
  const fileVersion = version(stat);
  const metadata = {
    segments,
    sizeBytes,
    fileVersion,
    mtimeMs: Number(stat.mtimeNs) / 1e6,
    observedAtMs,
    officeLock: await officeLock(mapped.path),
  };
  if (read.kind === "stat") return { result: { kind: "stat", ...metadata } };
  if (
    sizeBytes > read.maxBytes ||
    (sizeBytes >= EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES &&
      read.maxBytes <= EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES)
  )
    return { result: { kind: "requires_large_file_consent", ...metadata } };
  const handle = await NodeFSP.open(mapped.path, openFlags).catch((error) => {
    if (missing(error) || (error instanceof Error && "code" in error && error.code === "ELOOP"))
      return null;
    throw error;
  });
  if (!handle) return { result: { kind: "changed_during_read" } };
  try {
    const verified = await digestFileChunks(mapped, handle, readFileChunks(handle));
    if (!verified) return { result: { kind: "changed_during_read" } };
    return {
      verified,
      result: {
        kind: "sha256",
        ...metadata,
        officeLock: await officeLock(mapped.path),
        digest: verified.digest,
        receipt: issue(verified),
      },
    };
  } finally {
    await handle.close();
  }
}

export async function* readFileChunks(handle: NodeFSP.FileHandle) {
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
  for (;;) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
    if (bytesRead === 0) return;
    yield buffer.subarray(0, bytesRead);
  }
}

export async function digestFileChunks(
  mapped: Mapped,
  handle: NodeFSP.FileHandle,
  chunks: AsyncIterable<Uint8Array>,
): Promise<VerifiedDigest | null> {
  const fileVersion = version(mapped.stat);
  const samePath = () => matchesVerifiedFile(mapped.path, fileVersion);
  if (version(await handle.stat({ bigint: true })) !== fileVersion || !(await samePath()))
    return null;
  const hash = NodeCrypto.createHash("sha256");
  let unsafe = unsafeToLaunch(mapped.path, mapped.stat.mode, new Uint8Array());
  let count = 0;
  for await (const chunk of chunks) {
    if (count === 0) unsafe = unsafeToLaunch(mapped.path, mapped.stat.mode, chunk.subarray(0, 16));
    count += chunk.byteLength;
    if (BigInt(count) > mapped.stat.size) return null;
    hash.update(chunk);
  }
  if (
    BigInt(count) !== mapped.stat.size ||
    version(await handle.stat({ bigint: true })) !== fileVersion ||
    !(await samePath())
  )
    return null;
  return { path: mapped.path, fileVersion, digest: hash.digest("hex"), unsafe };
}
