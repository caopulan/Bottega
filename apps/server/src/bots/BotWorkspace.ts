import {
  BotRequestError,
  ProjectId,
  ThreadId,
  type BotWorkspaceFileInput,
  type BotWorkspaceListInput,
  type BotReadTopicInput,
  type BotDoc,
  type BotDocRef,
  type BotWorkspaceWriteInput,
} from "@renaissancemind/contracts";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import {
  appendLines,
  documentPath,
  isHistoryFile,
  memoryEntries,
  removedFacts,
} from "./botMemoryDocuments.ts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { SqlError } from "effect/sql/SqlError";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import * as Disk from "./botWorkspaceDisk.ts";

const projectIds = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(ProjectId)));
const timing = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const invalid = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
const oldGuide = [
  "# Bot workspace",
  "",
  "IDENTITY.md describes who you are. SOUL.md describes your responsibilities. MEMORY.md contains shared notes.",
  "Read relevant Markdown topics in memory/. Project-specific notes and topics belong under projects/ in the corresponding project's folder.",
  "Keep reference material in files/. Use t3_bot_suggest_memory to propose a change for the owner to review.",
  "",
].join("\n");
const guide = [
  "# Bot workspace",
  "",
  "IDENTITY.md describes your identity and SOUL.md your responsibilities. USER.md records the owner’s preferences.",
  "Keep shared facts in MEMORY.md, project facts in the corresponding project, and detailed notes in memory/.",
  "Use t3_bot_edit_memory to save durable facts directly. Use t3_bot_search_memory to find prior work. Keep reference files in files/.",
  "",
].join("\n");
export interface MemoryChange {
  document: string;
  update: (current: BotDoc) => Effect.Effect<string, BotRequestError | SqlError>;
}
export const memoryPath = (scope: string | null) =>
  scope === null
    ? "SOUL.md"
    : scope === ""
      ? "MEMORY.md"
      : `projects/${Disk.projectFolder(scope)}/MEMORY.md`;
export const fileParent = (relative: string) => relative.split("/").slice(0, -1).join("/");
interface WorkspaceInfo {
  root: string;
  projects: ReadonlyArray<ProjectId>;
  folder: string;
}
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const locks = yield* KeyedLock.make<string>();
  const { baseDir } = yield* ServerConfig.ServerConfig;
  const locate = Effect.fn("BotWorkspace.locate")(function* (botId: string) {
    const [row] = yield* sql<{
      name: string;
      project_ids: string;
      workspace_folder: string | null;
    }>`SELECT name,project_ids,workspace_folder FROM bots WHERE id=${botId}`;
    if (!row) return yield* invalid("not_found");
    let folder = row.workspace_folder;
    if (folder === null) {
      yield* sql`UPDATE bots SET workspace_folder=${Disk.folderStem(row.name)}||'-'||lower(hex(randomblob(12))) WHERE id=${botId} AND workspace_folder IS NULL`;
      const [assigned] = yield* sql<{
        workspace_folder: string;
      }>`SELECT workspace_folder FROM bots WHERE id=${botId}`;
      if (!assigned) return yield* invalid("not_found");
      folder = assigned.workspace_folder;
    }
    const root = yield* Disk.io(() => Disk.rootDirectory(baseDir, folder));
    return { root, folder, name: row.name, projects: yield* projectIds(row.project_ids) };
  });
  const layout = Effect.fn("BotWorkspace.layout")(function* (botId: string) {
    const home = yield* locate(botId);
    yield* Disk.io(async () => {
      for (const dir of ["memory", "projects", "files"])
        await Disk.subdirectory(home.root, dir, true);
      await Disk.seed(home.root, "AGENTS.md", guide);
      if ((await Disk.readDocument(home.root, "AGENTS.md")) === oldGuide)
        await Disk.writeDocument(home.root, "AGENTS.md", guide, Disk.digest(oldGuide));
      await Disk.seed(home.root, "CLAUDE.md", "@AGENTS.md\n");
    });
    if ((yield* Disk.io(() => Disk.documentStamp(home.root, "IDENTITY.md"))) === null) {
      const [seed] = yield* sql<{
        initial_identity: string | null;
      }>`SELECT initial_identity FROM bots WHERE id=${botId}`;
      yield* Disk.io(() =>
        Disk.seed(
          home.root,
          "IDENTITY.md",
          seed?.initial_identity ?? "# Identity\n\n" + home.name + "\n",
        ),
      );
    }
    return home;
  });
  const versions = Effect.fn("BotWorkspace.documentVersions")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
    relative: string,
    document = "MEMORY.md",
  ) {
    const [stored] =
      scope === null
        ? yield* sql<{
            body: string;
            revision: number;
          }>`SELECT purpose AS body,revision FROM bots WHERE id=${id}`
        : yield* sql<{
            body: string;
            revision: number;
          }>`SELECT body,revision FROM bot_memory WHERE bot_id=${id} AND scope=${scope} AND document=${document} ORDER BY revision DESC LIMIT 1`;
    const body = stored?.body ?? "";
    const [common] = yield* sql<{
      disk_hash: string;
    }>`SELECT disk_hash FROM bot_workspace_documents WHERE bot_id=${id} AND path=${relative}`;
    const disk = yield* Disk.io(() => Disk.readDocument(home.root, relative));
    if (disk !== null && (scope === null || document === "MEMORY.md") && disk.length > 12288)
      return yield* invalid("memory_limit");
    const dbHash = Disk.digest(body);
    const hash = disk === null ? null : Disk.digest(disk);
    return {
      body,
      revision: stored?.revision ?? 0,
      commonHash: common?.disk_hash,
      disk,
      dbHash,
      hash,
    };
  });
  const reconcileFile = Effect.fn("BotWorkspace.reconcileFile")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
    relative: string,
    document = "MEMORY.md",
  ) {
    const { body, revision, commonHash, disk, dbHash, hash } = yield* versions(
      id,
      home,
      scope,
      relative,
      document,
    );
    if (hash === dbHash && commonHash === hash) return { imported: false, removed: [] as string[] };
    let imported = false;
    let next = dbHash;
    const removedTopic =
      disk === null &&
      scope !== null &&
      document.startsWith("memory/") &&
      !isHistoryFile(document) &&
      commonHash === dbHash &&
      !!body;
    if (removedTopic) {
      yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at)
        VALUES(${id},${scope},${document},${revision + 1},'','workspace',${yield* timing})`;
      imported = true;
      next = Disk.digest("");
    } else if (disk === null || (hash !== dbHash && hash === commonHash)) {
      yield* Disk.io(() => Disk.writeDocument(home.root, relative, body, hash));
    } else if (disk !== body && hash !== null) {
      if (
        (commonHash !== undefined && commonHash !== dbHash) ||
        (commonHash === undefined && body)
      ) {
        // A pending UI edit and an independent editor save both survived a restart.
        const backup =
          "recovered/" + relative.replaceAll("/", "-") + "-" + dbHash.slice(0, 16) + ".md";
        yield* Disk.io(async () => {
          await Disk.subdirectory(home.root, "recovered", true);
          await Disk.seed(home.root, backup, body);
        });
      }
      const at = yield* timing;
      if (scope === null)
        yield* sql`UPDATE bots SET purpose=${disk},revision=revision+1,updated_at=${at} WHERE id=${id}`;
      else
        yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at) VALUES(${id},${scope},${document},${revision + 1},${disk},'workspace',${at})`;
      imported = true;
      next = hash;
    }
    yield* sql`INSERT INTO bot_workspace_documents(bot_id,path,disk_hash) VALUES(${id},${relative},${next}) ON CONFLICT(bot_id,path) DO UPDATE SET disk_hash=excluded.disk_hash`;
    if (scope !== null)
      yield* sql`UPDATE bot_memory SET dirty=0 WHERE bot_id=${id} AND scope=${scope} AND document=${document} AND dirty=1`;
    return {
      imported,
      removed:
        imported && scope !== null && !isHistoryFile(document)
          ? removedFacts(body, disk ?? "")
          : [],
    };
  }, sql.withTransaction);
  const archive = Effect.fn("BotWorkspace.archive")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string,
    lines: readonly string[],
    author: string,
  ) {
    if (!lines.length) return;
    const name = "memory/archive.md";
    const prefix = scope ? `projects/${Disk.projectFolder(scope)}/` : "";
    const relative = prefix + name;
    yield* reconcileFile(id, home, scope, relative, name);
    const current = yield* versions(id, home, scope, relative, name);
    if (!current.revision)
      yield* sql`INSERT OR IGNORE INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at)
      VALUES(${id},${scope},${name},0,${current.body},'workspace',${yield* timing})`;
    const at = yield* timing;
    let body = current.body,
      revision = current.revision;
    const touched = new Set<string>();
    // A full archive page is kept at its own path so long-lived bots can continue recording.
    for (const line of lines) {
      const next = appendLines(body, [line]);
      if (Buffer.byteLength(next) > 131072 && body) {
        const sealed = "memory/archive/" + at.slice(0, 10) + "-" + revision + ".md";
        yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at,dirty)
          VALUES(${id},${scope},${sealed},1,${body},${author},${at},1)`;
        touched.add(sealed);
        body = "";
        revision++;
      }
      body = appendLines(body, [line]);
    }
    yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at,dirty)
      VALUES(${id},${scope},${name},${revision + 1},${body},${author},${at},1)`;
    return [...touched, name];
  });
  const synced = Effect.fn("BotWorkspace.syncDocument")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
    document = "MEMORY.md",
  ) {
    if (scope !== null && scope !== "" && !home.projects.some((p) => p === scope))
      return yield* invalid("project");
    const relative =
      scope === null
        ? memoryPath(null)
        : yield* Disk.io(async () =>
            documentPath({ projectId: home.projects.find((id) => id === scope) ?? null, document }),
          );
    if (scope || document.includes("/"))
      yield* Disk.io(() =>
        Disk.subdirectory(
          home.root,
          document.includes("/") ? fileParent(relative) : fileParent(relative) + "/memory",
          true,
        ),
      );
    const { hash, dbHash, commonHash } = yield* versions(id, home, scope, relative, document);
    if (hash === dbHash && commonHash === hash) return false;
    if (
      hash === null &&
      document.startsWith("memory/") &&
      !isHistoryFile(document) &&
      commonHash === dbHash &&
      dbHash === Disk.digest("")
    )
      return false;
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        const result = yield* reconcileFile(id, home, scope, relative, document);
        if (scope !== null && result.removed.length) {
          const names = yield* archive(
            id,
            home,
            scope,
            result.removed.map((line) => document + " | " + line),
            "workspace",
          );
          for (const name of names ?? []) {
            const path = (scope ? `projects/${Disk.projectFolder(scope)}/` : "") + name;
            yield* Disk.io(() => Disk.subdirectory(home.root, fileParent(path), true));
            yield* reconcileFile(id, home, scope, path, name);
          }
        }
        return result.imported;
      }),
    );
  });
  const history = Effect.fn("BotWorkspace.history")(function* (ref: BotDocRef) {
    const home = yield* locate(ref.botId);
    const name = ref.document ?? "MEMORY.md";
    yield* synced(ref.botId, home, ref.projectId ?? "", name);
    const entries =
      yield* sql<BotDoc>`SELECT revision,CASE WHEN ${ref.includeHistoryText === false ? 0 : 1} OR revision=(SELECT max(m.revision) FROM bot_memory m WHERE m.bot_id=${ref.botId} AND m.scope=${ref.projectId ?? ""} AND m.document=${name}) THEN body ELSE '' END AS text,author,updated_at AS updatedAt
      FROM bot_memory WHERE bot_id=${ref.botId} AND scope=${ref.projectId ?? ""} AND document=${name}
      ORDER BY revision DESC LIMIT 20`;
    return { entries };
  });
  const mutate = Effect.fn("BotWorkspace.mutate")(
    function* (
      ref: BotDocRef,
      author: string,
      changes: ReadonlyArray<MemoryChange>,
      receipt?: { key: string; requestId: string; fingerprint: string },
    ) {
      const home = yield* layout(ref.botId);
      const scope = ref.projectId ?? "";
      const touched = new Set<string>();
      // Import editor changes before the mutation transaction so a stale edit cannot roll back their snapshot.
      for (const change of changes) yield* synced(ref.botId, home, scope, change.document);
      const head = Effect.fn("BotWorkspace.head")(function* (name: string) {
        const [row] =
          yield* sql<BotDoc>`SELECT revision,body AS text,author,updated_at AS updatedAt FROM bot_memory
        WHERE bot_id=${ref.botId} AND scope=${scope} AND document=${name} ORDER BY revision DESC LIMIT 1`;
        return row ?? { revision: 0, text: "", author, updatedAt: "" };
      });
      const put = Effect.fn("BotWorkspace.put")(function* (
        name: string,
        before: BotDoc,
        text: string,
      ) {
        if (before.text === text) return before;
        if (
          text.includes("\0") ||
          Buffer.byteLength(text) > 131072 ||
          (name === "MEMORY.md" && text.length > 12288)
        )
          return yield* invalid("memory_limit");
        const at = yield* timing;
        if (!before.revision)
          yield* sql`INSERT OR IGNORE INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at)
          VALUES(${ref.botId},${scope},${name},0,${before.text},'workspace',${at})`;
        const revision = before.revision + 1;
        yield* sql`INSERT INTO bot_memory(bot_id,scope,document,revision,body,author,updated_at,dirty)
        VALUES(${ref.botId},${scope},${name},${revision},${text},${author},${at},1)`;
        touched.add(name);
        return { revision, text, updatedAt: at, author };
      });
      const result = yield* sql.withTransaction(
        Effect.gen(function* () {
          if (receipt) {
            const [old] = yield* sql<{
              body: string;
            }>`SELECT body FROM bot_memory_proposals WHERE thread_id=${author} AND request_id=${receipt.requestId} AND bot_id=${ref.botId} AND decision IS NOT NULL`;
            if (old) {
              if (old.body !== receipt.fingerprint) return yield* invalid("conflict");
              return yield* head(changes[0]!.document);
            }
          }
          const removed: string[] = [];
          let last: BotDoc = { revision: 0, text: "", updatedAt: "", author };
          for (const change of changes) {
            const old = yield* head(change.document);
            const next = yield* change.update(old);
            if (!isHistoryFile(change.document))
              removed.push(
                ...removedFacts(old.text, next).map((line) => change.document + " | " + line),
              );
            if (
              /^memory\/journal\/\d{4}-\d{2}\.md$/.test(change.document) &&
              Buffer.byteLength(next) > 131072 &&
              old.text &&
              next.startsWith(old.text)
            ) {
              const sealed = change.document.slice(0, -3) + "." + old.revision + ".md";
              yield* put(sealed, yield* head(sealed), old.text);
              last = yield* put(
                change.document,
                old,
                next.slice(old.text.length).replace(/^\n/, ""),
              );
            } else last = yield* put(change.document, old, next);
          }
          if (removed.length) {
            for (const name of (yield* archive(ref.botId, home, scope, removed, author)) ?? [])
              touched.add(name);
          }
          if (receipt)
            yield* sql`INSERT INTO bot_memory_proposals(id,bot_id,scope,thread_id,request_id,base_revision,body,created_at,decision,decided_by)
          VALUES(${receipt.key},${ref.botId},${scope},${author},${receipt.requestId},${last.revision},${receipt.fingerprint},${yield* timing},'accept',${author}) ON CONFLICT(thread_id,request_id) DO UPDATE SET decision='accept',decided_by=excluded.decided_by`;
          return last;
        }),
      );
      let conflict = false;
      for (const name of touched) if (yield* synced(ref.botId, home, scope, name)) conflict = true;
      if (conflict) return yield* invalid("conflict");
      return result;
    },
    (effect, ref) => locks.withLock(ref.botId, effect),
  );
  const repair = Effect.fn("BotWorkspace.repair")(function* () {
    const pending = yield* sql<{
      bot_id: string;
      scope: string;
      document: string;
    }>`SELECT DISTINCT m.bot_id,m.scope,m.document FROM bot_memory m
      JOIN bots b ON b.id=m.bot_id WHERE m.dirty=1 AND (m.scope='' OR EXISTS(SELECT 1 FROM json_each(b.project_ids) WHERE value=m.scope)) LIMIT 64`;
    for (const row of pending) {
      yield* locks
        .withLock(
          row.bot_id,
          Effect.gen(function* () {
            const home = yield* locate(row.bot_id);
            yield* synced(row.bot_id, home, row.scope, row.document);
            yield* sql`UPDATE bot_memory SET dirty=0 WHERE bot_id=${row.bot_id} AND scope=${row.scope} AND document=${row.document} AND dirty=1`;
          }),
        )
        .pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Bot memory projection will be retried", {
              botId: row.bot_id,
              document: row.document,
              cause,
            }),
          ),
        );
    }
  });
  const ensure = Effect.fn("BotWorkspace.ensure")(function* (botId: string) {
    const home = yield* layout(botId);
    for (const scope of [null, "", ...home.projects]) yield* synced(botId, home, scope);
    yield* synced(botId, home, "", "USER.md");
    const pending = yield* sql<{
      scope: string;
      document: string;
    }>`SELECT DISTINCT scope,document FROM bot_memory
      WHERE bot_id=${botId} AND dirty=1`;
    for (const row of pending) {
      if (!row.scope || home.projects.some((id) => id === row.scope))
        yield* synced(botId, home, row.scope, row.document);
    }
    return home;
  });
  const topicHashes = new Map<string, { stamp: string | null; hash: string }>();
  const topicHint = Effect.fn("BotWorkspace.topicHint")(function* (
    home: WorkspaceInfo,
    relative: string,
  ) {
    const stamp = yield* Disk.io(() => Disk.documentStamp(home.root, relative));
    const key = home.root + "/" + relative;
    const cached = topicHashes.get(key);
    if (cached && stamp === cached.stamp) return cached.hash;
    const body = yield* Disk.io(() => Disk.readDocument(home.root, relative));
    const hash = Disk.digest(body ?? "").slice(0, 10);
    if (topicHashes.size >= 1024) topicHashes.clear();
    topicHashes.set(key, { stamp, hash });
    return hash;
  });
  const context = Effect.fn("BotWorkspace.context")(function* (
    id: string,
    projectId: ProjectId | null,
  ) {
    const home = yield* layout(id);
    yield* synced(id, home, null);
    yield* synced(id, home, "");
    yield* synced(id, home, "", "USER.md");
    if (projectId) yield* synced(id, home, projectId);
    const scopeDirs: Array<readonly [string, string]> = [["shared", "memory"]];
    if (projectId) scopeDirs.push(["project", `projects/${Disk.projectFolder(projectId)}/memory`]);
    const topics: string[] = [];
    for (const [scope, directory] of scopeDirs) {
      const entries = yield* Disk.io(() => Disk.list(home.root, directory));
      const sample = entries
        .filter(
          (e) =>
            !["journal", "archive", "archive.md"].includes(e.name) &&
            (e.kind === "directory" || /\.md$/i.test(e.name)),
        )
        .slice(0, 12);
      for (const entry of sample) {
        const hint =
          entry.kind === "directory"
            ? "/"
            : " (" + (yield* topicHint(home, directory + "/" + entry.name)) + ")";
        topics.push(scope + ": " + entry.name + hint);
      }
    }
    return { home, topics };
  });
  const checkPath = Effect.fn("BotWorkspace.checkPath")(function* (
    home: WorkspaceInfo,
    path: string,
  ) {
    const parts = yield* Disk.io(async () => Disk.segments(path));
    if (
      parts[0]?.toLowerCase() === "projects" &&
      (parts[0] !== "projects" ||
        (parts[1] && !home.projects.some((p) => Disk.projectFolder(p) === parts[1])))
    )
      return yield* invalid("project");
  });
  const list = Effect.fn("BotWorkspace.list")(function* (input: typeof BotWorkspaceListInput.Type) {
    const home = yield* layout(input.botId);
    const dir = input.directory ?? "";
    yield* checkPath(home, dir);
    const owners = new Map(home.projects.map((id) => [Disk.projectFolder(id), id] as const));
    const entries = (yield* Disk.io(() => Disk.list(home.root, dir))).filter(
      (f) => (dir !== "projects" || owners.has(f.name)) && (!input.after || f.name > input.after),
    );
    const history = yield* sql<{
      thread_id: ThreadId;
    }>`SELECT thread_id FROM bot_previous_homes WHERE bot_id=${input.botId} ORDER BY rowid DESC LIMIT 10`;
    return {
      root: home.root,
      entries: entries
        .slice(0, 100)
        .map((e) =>
          dir === "projects" && owners.has(e.name) ? { ...e, projectId: owners.get(e.name) } : e,
        ),
      next: entries.length > 100 ? entries[99]!.name : null,
      previousHomes: history.map((h) => h.thread_id),
    };
  });
  const managedRef = (botId: string, home: WorkspaceInfo, path: string): BotDocRef | null => {
    const parts = path.split("/");
    const projectId =
      parts[0] === "projects"
        ? home.projects.find((p) => Disk.projectFolder(p) === parts[1])
        : null;
    const document = projectId ? parts.slice(2).join("/") : path;
    return document === "MEMORY.md" ||
      (document === "USER.md" && !projectId) ||
      (document.startsWith("memory/") && /\.md$/i.test(document))
      ? { botId, projectId: projectId ?? null, document }
      : null;
  };
  const read = Effect.fn("BotWorkspace.read")(function* (input: typeof BotWorkspaceFileInput.Type) {
    const home = yield* locate(input.botId);
    yield* checkPath(home, input.path);
    const text = yield* Disk.io(() => Disk.readDocument(home.root, input.path));
    if (text === null) return yield* invalid("not_found");
    return { text, version: Disk.digest(text) };
  });
  const write = Effect.fn("BotWorkspace.write")(function* (
    input: typeof BotWorkspaceWriteInput.Type,
  ) {
    const home = yield* layout(input.botId);
    yield* checkPath(home, input.path);
    if (input.path.toLowerCase() === "user.md" && input.path !== "USER.md")
      return yield* invalid("workspace_path");
    const ref = managedRef(input.botId, home, input.path);
    if (ref) {
      const existing = yield* Disk.io(() => Disk.readDocument(home.root, input.path)).pipe(
        Effect.catchIf(
          (e) => e._tag === "BotRequestError" && e.reason === "not_found",
          () => Effect.succeed(null),
        ),
      );
      if ((existing === null ? null : Disk.digest(existing)) !== input.expectedVersion)
        return yield* invalid("conflict");
      if (
        input.text === null &&
        (!ref.document?.startsWith("memory/") || isHistoryFile(ref.document))
      )
        return yield* invalid("workspace_path");
      yield* mutate(ref, "workspace", [
        {
          document: ref.document!,
          update: (old) =>
            (existing ?? "") === old.text
              ? Effect.succeed(input.text ?? "")
              : Effect.fail(invalid("conflict")),
        },
      ]);
      if (input.text === null)
        yield* Disk.io(() => Disk.writeDocument(home.root, input.path, null, Disk.digest("")));
      return;
    }
    const canonical = [null, "", ...home.projects].find(
      (s) => memoryPath(s).toLowerCase() === input.path.toLowerCase(),
    );
    if (canonical !== undefined && (input.path !== memoryPath(canonical) || input.text === null))
      return yield* invalid("workspace_path");
    if (canonical !== undefined && input.text!.length > 12288)
      return yield* invalid("memory_limit");
    if (
      /^IDENTITY\.md$/i.test(input.path) &&
      (input.path !== "IDENTITY.md" || input.text === null || Buffer.byteLength(input.text) > 12288)
    )
      return yield* invalid("workspace_file");
    if (input.text === null && /^(?:AGENTS|CLAUDE)\.md$/i.test(input.path))
      return yield* invalid("workspace_path");
    yield* Disk.io(() =>
      Disk.writeDocument(home.root, input.path, input.text, input.expectedVersion),
    );
    if (canonical !== undefined) yield* synced(input.botId, home, canonical);
  });
  const observe = <A, E>(
    botId: string,
    directory: string,
    read: Effect.Effect<A, E>,
    name?: string,
    updates: Stream.Stream<unknown, E> = Stream.empty,
  ) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const home = yield* layout(botId);
        yield* checkPath(home, directory);
        const projectDirectory = home.projects.some(
          (id) => directory === fileParent(memoryPath(id)),
        );
        const root = yield* Disk.io(() =>
          Disk.subdirectory(home.root, directory, projectDirectory),
        );
        return Stream.merge(Disk.events(root, name), updates).pipe(
          Stream.mapEffect(() => read),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        );
      }),
    );
  const reader = Effect.fn("BotWorkspace.reader")(function* (threadId: ThreadId) {
    const [owner] = yield* sql<{
      bot_id: string;
      project_id: ProjectId | null;
    }>`SELECT bot_id,NULL AS project_id FROM bot_home_sessions WHERE thread_id=${threadId}
   UNION SELECT bot_id,project_id FROM bot_items WHERE current_thread=${threadId} AND state NOT IN ('cancelled','stopping')`;
    if (!owner) return yield* invalid("project");
    const home = yield* locate(owner.bot_id);
    if (owner.project_id && !home.projects.includes(owner.project_id))
      return yield* invalid("project");
    return { owner, home };
  });
  const readTopic = Effect.fn("BotWorkspace.readTopic")(function* (
    threadId: ThreadId,
    input: typeof BotReadTopicInput.Type,
  ) {
    const { owner, home } = yield* reader(threadId);
    if (input.scope === "project" && !owner.project_id) return yield* invalid("project");
    if (input.document === "history" || input.document === "recent_activity") {
      const scope = input.scope === "project" ? owner.project_id! : "";
      if (input.document === "history") {
        yield* synced(owner.bot_id, home, scope);
        const revisions = yield* sql<{
          revision: number;
          body: string;
          updated_at: string;
        }>`SELECT revision,body,updated_at FROM bot_memory WHERE bot_id=${owner.bot_id} AND scope=${scope} AND document='MEMORY.md' ORDER BY revision DESC LIMIT 20 OFFSET 1`;
        const chars = Array.from(
          revisions
            .map(
              (r) => "## Historical revision " + r.revision + " · " + r.updated_at + "\n" + r.body,
            )
            .join("\n\n"),
        );
        const start = input.offset ?? 0,
          end = start + 8000;
        return {
          text: chars.slice(start, end).join(""),
          nextOffset: chars.length > end ? end : null,
        };
      }
      if (input.scope !== "project") return { text: "", nextOffset: null };
      const rows = yield* sql<{
        title: string;
        state: string;
        result: string;
        updated_at: string;
      }>`SELECT substr(title,1,120) AS title,state,substr(result,1,500) AS result,updated_at FROM bot_items WHERE bot_id=${owner.bot_id} AND project_id=${scope} ORDER BY updated_at DESC LIMIT 20`;
      const chars = Array.from(
        rows
          .map((r) => r.updated_at + " · " + r.state + " · " + r.title + "\n" + r.result)
          .join("\n\n"),
      );
      const start = input.offset ?? 0,
        end = start + 8000;
      return {
        text: chars.slice(start, end).join(""),
        nextOffset: chars.length > end ? end : null,
      };
    }
    const scope = input.scope === "project" ? owner.project_id : null;
    const root = scope ? `projects/${Disk.projectFolder(scope)}/memory` : "memory";
    const dir = input.directory ? root + "/" + input.directory : root;
    if (input.document || input.topic) {
      if (scope && ["user", "soul", "identity"].includes(input.document ?? ""))
        return yield* invalid("project");
      const journalMonth =
        input.document === "journal" && !input.month
          ? (yield* sql<{
              month: string;
            }>`SELECT strftime('%Y-%m',${yield* timing},'localtime') AS month`)[0]!.month
          : input.month;
      const document = input.topic
        ? "memory/" + (input.directory ? input.directory + "/" : "") + input.topic
        : input.document === "user"
          ? "USER.md"
          : input.document === "archive"
            ? "memory/archive.md"
            : input.document === "journal"
              ? "memory/journal/" + journalMonth + ".md"
              : "MEMORY.md";
      let body: string;
      if (input.document === "identity" || input.document === "soul") {
        yield* context(owner.bot_id, owner.project_id);
        body = (yield* read({
          botId: owner.bot_id,
          path: input.document === "identity" ? "IDENTITY.md" : "SOUL.md",
        })).text;
      } else {
        const ref = { botId: owner.bot_id, projectId: scope, document };
        if (input.topic)
          yield* read({ botId: ref.botId, path: yield* Disk.io(async () => documentPath(ref)) });
        body = (yield* history(ref)).entries[0]?.text ?? "";
      }
      const start = input.offset ?? 0;
      if (input.entries) {
        const rows = memoryEntries(body).filter((r) => r.text.trim());
        const entries = [];
        let remaining = 8000;
        for (const row of rows.slice(start, start + 50)) {
          const chars = Array.from(row.text);
          if (entries.length && chars.length > remaining) break;
          entries.push({
            ...row,
            text:
              chars.length > remaining ? chars.slice(0, remaining - 1).join("") + "…" : row.text,
          });
          remaining -= chars.length + 1;
          if (remaining <= 0) break;
        }
        const end = start + entries.length;
        return {
          text: entries.map((row) => row.text).join("\n"),
          entries,
          nextOffset: rows.length > end ? end : null,
        };
      }
      const chars = Array.from(body);
      return {
        text: chars.slice(start, start + 8000).join(""),
        nextOffset: chars.length > start + 8000 ? start + 8000 : null,
      };
    }
    const items = (yield* Disk.io(() => Disk.list(home.root, dir))).filter(
      (x) =>
        (x.kind === "directory" || /\.md$/i.test(x.name)) && (!input.after || x.name > input.after),
    );
    return {
      topics: items.slice(0, 50).map((e) => (e.kind === "directory" ? e.name + "/" : e.name)),
      next: items.length > 50 ? items[49]!.name : null,
    };
  });
  return {
    locate,
    layout,
    history,
    mutate,
    sync: synced,
    ensure,
    context,
    list,
    read,
    write,
    observe,
    reader,
    readTopic,
    repair,
  };
});
