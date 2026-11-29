import {
  BotRequestError,
  ProjectId,
  ThreadId,
  type BotWorkspaceFileInput,
  type BotWorkspaceListInput,
  type BotReadTopicInput,
  type BotWorkspaceWriteInput,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import * as Disk from "./botWorkspaceDisk.ts";

const projectIds = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(ProjectId)));
const timing = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const invalid = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
const guide = [
  "# Bot workspace",
  "",
  "IDENTITY.md describes who you are. SOUL.md describes your responsibilities. MEMORY.md contains shared notes.",
  "Read relevant Markdown topics in memory/. Project-specific notes and topics belong under projects/ in the corresponding project's folder.",
  "Keep reference material in files/. Use t3_bot_suggest_memory to propose a change for the owner to review.",
  "",
].join("\n");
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
      await Disk.seed(home.root, "IDENTITY.md", "# Identity\n\n" + home.name + "\n");
      await Disk.seed(home.root, "AGENTS.md", guide);
      await Disk.seed(home.root, "CLAUDE.md", "@AGENTS.md\n");
    });
    return home;
  });
  const versions = Effect.fn("BotWorkspace.documentVersions")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
    relative: string,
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
          }>`SELECT body,revision FROM bot_memory WHERE bot_id=${id} AND scope=${scope} ORDER BY revision DESC LIMIT 1`;
    const body = stored?.body ?? "";
    const [common] = yield* sql<{
      disk_hash: string;
    }>`SELECT disk_hash FROM bot_workspace_documents WHERE bot_id=${id} AND path=${relative}`;
    const disk = yield* Disk.io(() => Disk.readDocument(home.root, relative));
    if (disk !== null && disk.length > 12288) return yield* invalid("memory_limit");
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
  const reconcile = Effect.fn("BotWorkspace.reconcile")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
    relative: string,
  ) {
    const { body, revision, commonHash, disk, dbHash, hash } = yield* versions(
      id,
      home,
      scope,
      relative,
    );
    if (hash === dbHash && commonHash === hash) return false;
    let imported = false;
    let next = dbHash;
    if (disk === null || (hash !== dbHash && hash === commonHash)) {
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
        yield* sql`INSERT INTO bot_memory(bot_id,scope,revision,body,author,updated_at) VALUES(${id},${scope},${revision + 1},${disk},'workspace',${at})`;
      imported = true;
      next = hash;
    }
    yield* sql`INSERT INTO bot_workspace_documents(bot_id,path,disk_hash) VALUES(${id},${relative},${next}) ON CONFLICT(bot_id,path) DO UPDATE SET disk_hash=excluded.disk_hash`;
    return imported;
  }, sql.withTransaction);
  const synced = Effect.fn("BotWorkspace.syncDocument")(function* (
    id: string,
    home: WorkspaceInfo,
    scope: string | null,
  ) {
    if (scope !== null && scope !== "" && !home.projects.some((p) => p === scope))
      return yield* invalid("project");
    const relative = memoryPath(scope);
    if (scope)
      yield* Disk.io(() =>
        Disk.subdirectory(home.root, `projects/${Disk.projectFolder(scope)}/memory`, true),
      );
    // Most reads, including directory notifications, should not acquire SQLite's write lock.
    const { hash, dbHash, commonHash } = yield* versions(id, home, scope, relative);
    if (hash === dbHash && commonHash === hash) return false;
    return yield* reconcile(id, home, scope, relative);
  });
  const ensure = Effect.fn("BotWorkspace.ensure")(function* (botId: string) {
    const home = yield* layout(botId);
    for (const scope of [null, "", ...home.projects]) yield* synced(botId, home, scope);
    return home;
  });
  const context = Effect.fn("BotWorkspace.context")(function* (
    id: string,
    projectId: ProjectId | null,
  ) {
    const home = yield* layout(id);
    yield* synced(id, home, null);
    yield* synced(id, home, "");
    if (projectId) yield* synced(id, home, projectId);
    const scopeDirs: Array<readonly [string, string]> = [["shared", "memory"]];
    if (projectId) scopeDirs.push(["project", `projects/${Disk.projectFolder(projectId)}/memory`]);
    const topics: string[] = [];
    for (const [scope, directory] of scopeDirs) {
      const entries = yield* Disk.io(() => Disk.list(home.root, directory));
      const sample = entries
        .filter((e) => e.kind === "directory" || /\.md$/i.test(e.name))
        .slice(0, 12);
      if (sample.length)
        topics.push(
          scope +
            ": " +
            sample
              .map((e) => e.name + (e.kind === "directory" ? "/" : ""))
              .join(", ")
              .slice(0, 380),
        );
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
  }, sql.withTransaction);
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
  const readTopic = Effect.fn("BotWorkspace.readTopic")(function* (
    threadId: ThreadId,
    input: typeof BotReadTopicInput.Type,
  ) {
    const [owner] = yield* sql<{
      bot_id: string;
      project_id: ProjectId | null;
    }>`SELECT id AS bot_id,NULL AS project_id FROM bots WHERE home_thread_id=${threadId}
   UNION SELECT bot_id,NULL FROM bot_previous_homes WHERE thread_id=${threadId}
   UNION SELECT bot_id,project_id FROM bot_items WHERE current_thread=${threadId} AND state NOT IN ('cancelled','stopping')`;
    if (!owner) return yield* invalid("project");
    const home = yield* locate(owner.bot_id);
    if (owner.project_id && !home.projects.includes(owner.project_id))
      return yield* invalid("project");
    if (input.scope === "project" && !owner.project_id) return yield* invalid("project");
    if (input.document === "archive" || input.document === "recent_activity") {
      const scope = input.scope === "project" ? owner.project_id! : "";
      if (input.document === "archive") {
        yield* synced(owner.bot_id, home, scope);
        const revisions = yield* sql<{
          revision: number;
          body: string;
          updated_at: string;
        }>`SELECT revision,body,updated_at FROM bot_memory WHERE bot_id=${owner.bot_id} AND scope=${scope} ORDER BY revision DESC LIMIT 20 OFFSET 1`;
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
    if (input.document) {
      if (input.scope === "project" && input.document !== "memory")
        return yield* invalid("project");
      yield* context(owner.bot_id, owner.project_id);
      const path =
        input.document === "identity"
          ? "IDENTITY.md"
          : input.document === "soul"
            ? "SOUL.md"
            : memoryPath(input.scope === "project" ? owner.project_id! : "");
      const doc = yield* read({ botId: owner.bot_id, path });
      const chars = Array.from(doc.text),
        start = input.offset ?? 0,
        end = start + 8000;
      return {
        text: chars.slice(start, end).join(""),
        nextOffset: chars.length > end ? end : null,
      };
    }
    const root =
      input.scope === "shared"
        ? "memory"
        : `projects/${Disk.projectFolder(owner.project_id!)}/memory`;
    const dir = input.directory ? root + "/" + input.directory : root;
    if (input.topic !== undefined) {
      if (!/\.md$/i.test(input.topic)) return yield* invalid("workspace_file");
      const doc = yield* read({ botId: owner.bot_id, path: dir + "/" + input.topic });
      const chars = Array.from(doc.text),
        start = input.offset ?? 0,
        end = start + 8000;
      return {
        text: chars.slice(start, end).join(""),
        nextOffset: chars.length > end ? end : null,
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
  return { locate, layout, sync: synced, ensure, context, list, read, write, observe, readTopic };
});
