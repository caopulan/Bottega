// @effect-diagnostics nodeBuiltinImport:off -- exercise real filesystem names, descriptors and Git worktrees.
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  ExternalSyncGroupId,
  EXTERNAL_SYNC_LARGE_FILE_THRESHOLD_BYTES as threshold,
  ProjectId,
  type SyncFileTarget,
} from "@renaissancemind/contracts";
import {
  digestFileChunks,
  HASH_CHUNK_BYTES,
  mapSyncFile,
  matchMemberName,
  observeFile,
  readFileChunks,
  validSyncSegment,
  unsafeToLaunch,
} from "./syncedFileFingerprint.ts";
import { inspectSyncMarker, resolveSyncIdentity } from "../project/externalSyncIdentity.ts";

const git = NodeUtil.promisify(NodeChildProcess.execFile);
const projectId = ProjectId.make("sync-fixture");

describe("external file sync on the host filesystem", () => {
  let base: string, root: string;
  beforeEach(async () => {
    base = await NodeFSP.realpath(
      await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "bottega-sync-tests-")),
    );
    root = NodePath.join(base, "project");
    await NodeFSP.mkdir(root);
  });
  afterEach(async () => {
    await NodeFSP.rm(base, { recursive: true, force: true });
  });
  const member = (...segments: string[]): SyncFileTarget => ({
    kind: "member",
    projectId,
    segments,
  });
  const source = (filePath: string): SyncFileTarget => ({
    kind: "source",
    projectId,
    context: { kind: "project" },
    path: filePath,
  });
  const map = (target: SyncFileTarget, cwd = root) =>
    mapSyncFile(
      {
        workspaceRoot: root,
        cwd,
        trackedFolders: [{ path: NodePath.join(base, "tracked") }],
        stateDir: NodePath.join(root, "userdata"),
      },
      target,
    );
  const file = async (name: string) => {
    const mapped = await map(member(name));
    if ("kind" in mapped) throw new Error(mapped.kind);
    return mapped;
  };
  const stat = async (name: string) =>
    (
      await observeFile(
        await file(name),
        { kind: "stat" },
        () => {
          throw new Error("stat issued a receipt");
        },
        123,
      )
    ).result;

  it("derives distinct root and child UUIDs and the same UUID for NFC and NFD subpaths", () => {
    const ruleId = ExternalSyncGroupId.make("22222222-2222-4222-8222-222222222222");
    const makeIdentity = (parent: string, ...parts: string[]) =>
      resolveSyncIdentity(NodePath.join(parent, ...parts), { kind: "inherit" }, null, {
        revision: 1,
        markersEnabled: false,
        roots: { [ruleId]: { label: "Root", rootPath: parent } },
      });
    expect(makeIdentity(root)).toEqual({
      source: "root_rule",
      id: "d8bbdba1-c0ce-5baf-8b70-854dcdd66469",
    });
    expect(makeIdentity(root, "Café")).toEqual({
      source: "root_rule",
      id: "02742323-f376-5e1f-b400-df2569cf5cf1",
    });
    expect(makeIdentity(root, "Café")).toEqual(makeIdentity(base, "Cafe\u0301"));
    expect(makeIdentity(root, "Finance")).not.toEqual(makeIdentity(root, "Design"));
  });

  it("stats an unreadable file and never issues a digest receipt for metadata", async () => {
    const name = "report.pdf";
    await NodeFSP.writeFile(NodePath.join(root, name), "on demand", { mode: 0o000 });
    expect(await stat(name)).toMatchObject({
      kind: "stat",
      sizeBytes: 9,
      observedAtMs: 123,
      segments: [name],
      officeLock: { status: "none" },
    });
    await NodeFSP.chmod(NodePath.join(root, name), 0o600);
    const result = await observeFile(
      await file(name),
      { kind: "sha256", maxBytes: threshold },
      () => "receipt",
      124,
    );
    expect(result.result).toMatchObject({
      kind: "sha256",
      receipt: "receipt",
      digest: NodeCrypto.createHash("sha256").update("on demand").digest("hex"),
    });
  });

  it("requires consent at exactly 50 MB, honors smaller limits, and detects middle-byte changes", async () => {
    const location = NodePath.join(root, "large.txt");
    const handle = await NodeFSP.open(location, "wx");
    try {
      await handle.truncate(threshold);
      const hash = async (maxBytes: number) =>
        (
          await observeFile(
            await file("large.txt"),
            { kind: "sha256", maxBytes },
            () => "receipt",
            0,
          )
        ).result;
      expect(await hash(threshold)).toMatchObject({
        kind: "requires_large_file_consent",
        sizeBytes: threshold,
      });
      expect(await hash(10)).toMatchObject({ kind: "requires_large_file_consent" });
      const first = await hash(Number.MAX_SAFE_INTEGER);
      await handle.write(Buffer.from("x"), 0, 1, threshold / 2);
      const last = await hash(Number.MAX_SAFE_INTEGER);
      expect(first.kind).toBe("sha256");
      expect(last.kind).toBe("sha256");
      if (first.kind === "sha256" && last.kind === "sha256")
        expect(last.digest).not.toBe(first.digest);
    } finally {
      await handle.close();
    }
  });

  it("rejects an atomic replacement after the first 256 KiB even when the open descriptor is still readable", async () => {
    const location = NodePath.join(root, "data.txt");
    const bytes = Buffer.alloc(HASH_CHUNK_BYTES * 2, 0x41);
    await NodeFSP.writeFile(location, bytes);
    const mapped = await file("data.txt");
    const handle = await NodeFSP.open(location, "r");
    try {
      async function* replaceDuringRead() {
        let first = true;
        for await (const chunk of readFileChunks(handle)) {
          yield chunk;
          if (first) {
            expect(chunk.byteLength).toBe(HASH_CHUNK_BYTES);
            first = false;
            await NodeFSP.writeFile(NodePath.join(root, "updated.txt"), bytes);
            await NodeFSP.rename(NodePath.join(root, "updated.txt"), location);
          }
        }
      }
      expect(await digestFileChunks(mapped, handle, replaceDuringRead())).toBeNull();
      expect(
        (await observeFile(mapped, { kind: "sha256", maxBytes: threshold }, () => "receipt", 0))
          .result,
      ).toEqual({ kind: "changed_during_read" });
    } finally {
      await handle.close();
    }
  });

  it.each(["~$Document.docx", "~$ocument.docx", "~$cument.docx", ".~lock.Document.docx#"])(
    "reports the existence of %s without reading the owner file",
    async (name) => {
      await NodeFSP.writeFile(NodePath.join(root, "Document.docx"), "document");
      await NodeFSP.writeFile(NodePath.join(root, name), "", { mode: 0 });
      expect(await stat("Document.docx")).toMatchObject({
        officeLock: { status: "detected", lockFileName: name },
      });
    },
  );

  it("resolves draft-relative and absolute paths, case and NFC, and rejects redirects and internal paths", async () => {
    const sub = NodePath.join(root, "nested");
    await NodeFSP.mkdir(sub);
    await NodeFSP.writeFile(NodePath.join(sub, "Résumé.pdf"), "file");
    const alias = "re\u0301sume\u0301.PDF";
    expect(await map(member("NESTED", alias))).toMatchObject({
      path: expect.stringContaining("nested"),
    });
    expect(await map(source(alias), sub)).toMatchObject({
      path: expect.stringContaining("nested"),
    });
    expect(await map(source(NodePath.join(sub, "Résumé.pdf")))).toMatchObject({
      path: expect.stringContaining("nested"),
    });
    expect(await map(member("missing.txt"))).toMatchObject({ kind: "missing" });
    await NodeFSP.symlink(
      sub,
      NodePath.join(root, "redirect"),
      HostProcess.Platform.defaultValue() === "win32" ? "junction" : "dir",
    );
    expect(await map(member("redirect", "Résumé.pdf"))).toEqual({
      kind: "unmapped",
      reason: "symlink",
    });
    expect(
      await map(source(NodePath.join(sub, "Résumé.pdf")), NodePath.join(root, "redirect")),
    ).toEqual({
      kind: "unmapped",
      reason: "symlink",
    });
    expect(await map(source(NodePath.join(base, "tracked", "file.txt")))).toEqual({
      kind: "unmapped",
      reason: "tracked_folder",
    });
    expect(await map(source(NodePath.join(base, "outside.txt")))).toEqual({
      kind: "unmapped",
      reason: "outside_root",
    });
    expect(await map(member("userdata", "statev2.sqlite"))).toEqual({
      kind: "unmapped",
      reason: "outside_root",
    });
    expect(await map(member(".GiT", "config"))).toEqual({
      kind: "unmapped",
      reason: "invalid_segment",
    });
    expect(await map(member("CON.txt"))).toEqual({ kind: "unmapped", reason: "invalid_segment" });
    expect(matchMemberName(["File", "file"], "File")).toEqual({ name: "File" });
    expect(matchMemberName(["File", "file"], "FILE")).toEqual({
      kind: "unmapped",
      reason: "ambiguous_name",
    });
    expect(matchMemberName(["é", "e\u0301"], "É")).toEqual({
      kind: "unmapped",
      reason: "ambiguous_name",
    });
    for (const name of ["..", ".", "x:stream", "LPT1", "COM³.md", "x.", "x ", "a\\b", "nul\0"])
      expect(validSyncSegment(name, true)).toBe(false);
  });

  it("resolves exact names and rejects fallback collisions on filesystems that store both spellings", async () => {
    await NodeFSP.writeFile(NodePath.join(root, "File.txt"), "upper");
    const other = await NodeFSP.open(NodePath.join(root, "file.txt"), "wx").catch((error) => {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") return null;
      throw error;
    });
    if (other) await other.close();
    expect(await map(member("File.txt"))).toMatchObject({ path: NodePath.join(root, "File.txt") });
    if (other)
      expect(await map(member("FILE.TXT"))).toEqual({ kind: "unmapped", reason: "ambiguous_name" });
    else
      expect(await map(member("FILE.TXT"))).toMatchObject({
        path: NodePath.join(root, "File.txt"),
      });
  });

  it("rejects real linked worktrees including a project rooted below one, and permits a real submodule", async () => {
    const repo = NodePath.join(base, "repo");
    await NodeFSP.mkdir(repo);
    const run = (cwd: string, ...args: string[]) => git("git", ["-C", cwd, ...args]);
    await run(repo, "init", "-q");
    await NodeFSP.writeFile(NodePath.join(repo, "file.txt"), "git");
    await run(repo, "add", "file.txt");
    await run(
      repo,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.test",
      "commit",
      "-qm",
      "fixture",
    );
    const linked = NodePath.join(root, "linked");
    await run(repo, "worktree", "add", "-q", "--detach", linked);
    expect(await map(member("linked", "file.txt"))).toEqual({
      kind: "unmapped",
      reason: "worktree",
    });
    expect(await map(source(NodePath.join(root, "regular.txt")), linked)).toEqual({
      kind: "unmapped",
      reason: "worktree",
    });
    root = linked;
    expect(await map(source("file.txt"))).toEqual({ kind: "unmapped", reason: "worktree" });
    root = NodePath.join(base, "project");
    await run(root, "init", "-q");
    await run(root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo, "module");
    expect(await map(member("module", "file.txt"))).toMatchObject({
      path: NodePath.join(root, "module", "file.txt"),
    });
  });

  it("restricts marker parsing and launchable file kinds", async () => {
    const marker = NodePath.join(root, ".bottega-sync");
    expect(await inspectSyncMarker(root)).toEqual({ status: "missing", markerId: null });
    const created = await inspectSyncMarker(root, { action: "create" });
    expect(created.status).toBe("created");
    if (!created.markerId) throw new Error("Marker missing after create");
    expect((await inspectSyncMarker(root, { action: "create", id: created.markerId })).status).toBe(
      "synced",
    );
    for (const data of [
      "x".repeat(65),
      created.markerId.toUpperCase(),
      created.markerId + "\nextra",
    ]) {
      await NodeFSP.writeFile(marker, data);
      expect((await inspectSyncMarker(root)).status).toBe("invalid");
    }
    await NodeFSP.unlink(marker);
    await NodeFSP.mkdir(marker);
    expect((await inspectSyncMarker(root)).status).toBe("invalid");
    for (const name of [
      "run.exe",
      "run.command",
      "run.bat",
      "run.js",
      "shortcut.lnk",
      NodePath.join("Tool.app", "notes.txt"),
    ])
      expect(unsafeToLaunch(name, 0n, new Uint8Array())).toBe(true);
    expect(unsafeToLaunch("notes.txt", 0n, Buffer.from("#!/bin/sh"))).toBe(true);
    expect(unsafeToLaunch("notes.pdf", 0n, Buffer.from("4d5a", "hex"))).toBe(true);
    expect(unsafeToLaunch("notes.pdf", 0n, Buffer.from("%PDF-1.7"))).toBe(false);
  });
});
