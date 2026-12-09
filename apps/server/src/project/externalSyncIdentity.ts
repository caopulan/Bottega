// @effect-diagnostics nodeBuiltinImport:off -- UUIDv5 and exclusive, no-follow file descriptors are native boundaries.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  ExternalSyncGroupId,
  SyncPolicy,
  SyncIdentity,
  NonNegativeInt,
  type ExternalSyncRulesSettings,
  type ProjectsSyncMarkerInput,
  type ProjectsSyncMarkerResult,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";

export const ExternalSyncState = Schema.Struct({
  revision: NonNegativeInt,
  policy: SyncPolicy,
  markerId: Schema.NullOr(ExternalSyncGroupId),
  effective: Schema.NullOr(SyncIdentity),
});
export type ExternalSyncState = typeof ExternalSyncState.Type;
export const initialExternalSyncState: ExternalSyncState = {
  revision: 0,
  policy: { kind: "inherit" },
  markerId: null,
  effective: null,
};

export function syncEventFields(state: ExternalSyncState) {
  return {
    syncIdentity: state.effective,
    syncPolicy: state.policy,
    syncRevision: state.revision,
    syncMarkerId: state.markerId,
  };
}

export function resolveSyncIdentity(
  workspaceRoot: string,
  policy: SyncPolicy,
  markerId: ExternalSyncGroupId | null,
  rules: ExternalSyncRulesSettings,
): SyncIdentity | null {
  if (policy.kind === "disabled") return null;
  if (policy.kind === "bound") return { id: policy.id, source: "project_binding" };
  if (rules.markersEnabled && markerId !== null) return { id: markerId, source: "marker_file" };
  let match: { id: string; segments: string[] } | undefined;
  for (const [id, rule] of Object.entries(rules.roots)) {
    const relative = NodePath.relative(rule.rootPath, workspaceRoot);
    if (
      relative === ".." ||
      relative.startsWith(".." + NodePath.sep) ||
      NodePath.isAbsolute(relative)
    )
      continue;
    const segments =
      relative === ""
        ? []
        : relative.split(NodePath.sep).map((segment) => segment.normalize("NFC"));
    if (!match || segments.length < match.segments.length) match = { id, segments };
  }
  if (!match) return null;
  const bytes = NodeCrypto.createHash("sha1")
    .update(Buffer.from(match.id.replaceAll("-", ""), "hex"))
    .update("bottega.external-sync.project.v1\0" + JSON.stringify(match.segments))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return {
    source: "root_rule",
    id: ExternalSyncGroupId.make(
      [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
        "-",
      ),
    ),
  };
}

export const normalizeSyncRuleRoot = (root: string) =>
  NodePath.isAbsolute(root) && !root.includes("\0") && !/^[\\\\/]{2}[?.][\\\\/]/u.test(root)
    ? NodePath.resolve(root)
    : null;

export const sameSyncState = Schema.toEquivalence(ExternalSyncState);

const isSyncGroupId = Schema.is(ExternalSyncGroupId);

type Marker = Pick<ProjectsSyncMarkerResult, "status" | "markerId" | "conflictMarkerId">;
function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

async function readMarker(filePath: string): Promise<Marker> {
  const invalid: Marker = { status: "invalid", markerId: null };
  try {
    const stat = await NodeFSP.lstat(filePath);
    if (!stat.isFile() || stat.size > 64) return invalid;
    const file = await NodeFSP.open(
      filePath,
      NodeFS.constants.O_RDONLY |
        (NodeFS.constants.O_NOFOLLOW ?? 0) |
        (NodeFS.constants.O_NONBLOCK ?? 0),
    );
    try {
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.size > 64n) return invalid;
      const buffer = Buffer.alloc(64);
      const { bytesRead } = await file.read(buffer, 0, 64, 0);
      const after = await NodeFSP.lstat(filePath, { bigint: true });
      if (
        after.dev !== before.dev ||
        after.ino !== before.ino ||
        after.ctimeNs !== before.ctimeNs ||
        before.size !== BigInt(bytesRead) ||
        !after.isFile()
      )
        return invalid;
      const id = buffer.toString("utf8", 0, bytesRead).replace(/\r?\n$/u, "");
      return isSyncGroupId(id) ? { status: "synced", markerId: id } : invalid;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (hasCode(error, "ENOENT")) return { status: "missing", markerId: null };
    if (hasCode(error, "ELOOP")) return invalid;
    throw error;
  }
}

export async function inspectSyncMarker(
  workspaceRoot: string,
  request?: Pick<ProjectsSyncMarkerInput, "action" | "id">,
): Promise<Marker> {
  const registeredRoot = await NodeFSP.realpath(workspaceRoot).catch((error) => {
    if (hasCode(error, "ENOENT")) return null;
    throw error;
  });
  if (registeredRoot === null) return { status: "missing", markerId: null };
  if (
    !NodePath.isAbsolute(workspaceRoot) ||
    NodePath.relative(registeredRoot, workspaceRoot) !== ""
  )
    return { status: "invalid", markerId: null };
  const filePath = NodePath.join(workspaceRoot, ".bottega-sync");
  if (request?.action !== "create") return readMarker(filePath);
  const id = request.id ?? ExternalSyncGroupId.make(NodeCrypto.randomUUID());
  try {
    await NodeFSP.writeFile(filePath, id + "\n", { flag: "wx", mode: 0o600 });
    const verified = await readMarker(filePath);
    if (verified.markerId === id) return { status: "created", markerId: id };
    return verified.markerId === null
      ? verified
      : { ...verified, status: "conflict", conflictMarkerId: verified.markerId };
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
    const existing = await readMarker(filePath);
    return existing.markerId !== null && existing.markerId !== id
      ? { ...existing, status: "conflict", conflictMarkerId: existing.markerId }
      : existing;
  }
}
