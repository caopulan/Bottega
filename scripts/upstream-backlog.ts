#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag } from "effect/cli";

import { git } from "./check-changed.ts";

const statuses = [
  "decision",
  "partial",
  "deferred",
  "needs-review",
  "inapplicable",
  "integrated",
] as const;
const labels = {
  decision: "待决定",
  partial: "已合入一部分",
  deferred: "暂缓",
  "needs-review": "历史记录待核对",
  inapplicable: "当前不适用",
  integrated: "已从待办合入",
} satisfies Record<(typeof statuses)[number], string>;
const sha = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/));
const positiveInt = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));
const source = Schema.Struct({
  pr: Schema.optionalKey(positiveInt),
  commit: sha,
  nightly: Schema.optionalKey(positiveInt),
});
const item = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  area: Schema.NonEmptyString,
  title: Schema.NonEmptyString,
  status: Schema.Literals(statuses),
  sources: Schema.NonEmptyArray(source),
  current: Schema.NonEmptyString,
  revisitWhen: Schema.optionalKey(Schema.NonEmptyString),
  paths: Schema.Array(Schema.NonEmptyString),
});
const ledger = Schema.Struct({
  version: Schema.Literal(1),
  upstream: Schema.Literals(["caopulan/bottega", "pingdotgg/t3code"]),
  reviewedThrough: Schema.Struct({ tag: Schema.NonEmptyString, commit: sha }),
  coverage: Schema.NonEmptyString,
  items: Schema.Array(item),
});
type Ledger = typeof ledger.Type;
type Item = typeof item.Type;
const decodeLedger = Schema.decodeEffect(Schema.fromJsonString(ledger));
const dataFile = new URL("../docs/operations/upstream/backlog.json", import.meta.url);
const indexFile = new URL("../docs/operations/upstream-backlog.md", import.meta.url);

export function ledgerProblems(items: ReadonlyArray<Item>): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];
  for (const entry of items) {
    const keys = [`id ${entry.id}`];
    const prs = new Set<number>();
    for (const { pr, commit } of entry.sources) {
      keys.push(`commit ${commit}`);
      if (pr !== undefined) prs.add(pr);
    }
    for (const pr of prs) keys.push(`#${pr}`);
    for (const key of keys) {
      const previous = seen.get(key);
      if (previous !== undefined) problems.push(`${key} 重复出现于 ${previous} 和 ${entry.id}`);
      seen.set(key, entry.id);
    }
    if (entry.status !== "integrated" && !entry.revisitWhen?.trim()) {
      problems.push(`${entry.id} 缺少重看条件`);
    }
    for (const path of entry.paths) {
      if (/^(\/|[A-Za-z]:)|\\|(^|\/)\.\.?(\/|$)/.test(path)) {
        problems.push(`${entry.id} 的路径应相对于仓库根目录：${path}`);
      }
    }
  }
  return problems;
}

const readLedger = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const data = yield* decodeLedger(yield* fs.readFileString(yield* path.fromFileUrl(dataFile)));
  const problems = ledgerProblems(data.items);
  if (problems.length) return yield* Effect.fail(problems.join("\n"));
  return data;
});

function sourceLinks(entry: Item, repo: string) {
  return entry.sources
    .map(({ pr, commit }) =>
      pr === undefined
        ? `[${commit.slice(0, 8)}](${repo}/commit/${commit})`
        : `[#${pr}](${repo}/pull/${pr}) [${commit.slice(0, 8)}](${repo}/commit/${commit})`,
    )
    .join(" · ");
}

function renderItem(entry: Item, repo: string) {
  const detail = entry.revisitWhen ? `\n\n  **重看条件**　${entry.revisitWhen}` : "";
  return `- **${entry.title}**（${entry.area}）\n\n  ${entry.current}${detail} ${sourceLinks(entry, repo)}`;
}

function sections(items: ReadonlyArray<Item>, repo: string, groupHistory = false) {
  return statuses.flatMap((status) => {
    const entries = items.filter((entry) => entry.status === status);
    if (!entries.length) return [];
    const heading = `## ${labels[status]}（${entries.length}）`;
    if (groupHistory && (status === "needs-review" || status === "inapplicable")) {
      return [
        heading,
        ...Array.from(
          Map.groupBy(entries, (entry) => entry.area),
          ([area, group]) =>
            `<details>\n<summary>${area}（${group.length}）</summary>\n\n${group.map((entry) => renderItem(entry, repo)).join("\n\n")}\n\n</details>`,
        ),
      ];
    }
    return [heading, ...entries.map((entry) => renderItem(entry, repo))];
  });
}

export function renderIndex(data: Ledger): string {
  const repo = `https://github.com/${data.upstream}`;
  return (
    [
      "# 官方更新待办",
      `审查进度已到 [${data.reviewedThrough.tag}](${repo}/releases/tag/${data.reviewedThrough.tag})。${data.coverage}`,
      "按功能查阅下面的记录。每个条目保留官方来源、现行行为和重看条件。[编辑台账](upstream/backlog.json) · [下次怎样核对](#维护方式)",
      ...sections(data.items, repo, true),
      "## 维护方式",
      "1. 在含有新旧官方提交的 Git 仓库中取得新 Nightly 标签。在本 fork 根目录运行 `vp run upstream:backlog review <新标签> --repo <官方仓库路径>`。输出列出两次发布之间的每笔提交，并标出与旧条目相交的文件或关联的 PR。",
      "2. 对照标出的旧条目、对应的重看条件和当前 fork，再决定是否移植。当文件改名或功能换了实现，更新条目的 `paths`。旧审查缺少逐项结论的先保留为 `needs-review`，通过代码和操作验收后再定性。",
      "3. 编辑 `docs/operations/upstream/backlog.json`。同一功能的一组提交共用稳定的 `id`，能够独立决定的改动分开记录。部分合入时写清已采用和仍缺的部分。原先暂缓的条目全部落地后改为 `integrated`，保留上游 SHA 和 PR。",
      "4. 审查完本批次再更新 `reviewedThrough` 的标签和完整提交号。运行 `vp run upstream:backlog write` 生成本页，再运行 `vp run upstream:backlog check` 核对。将数据和索引一同提交。",
      "回填旧记录时，可运行 `vp run upstream:backlog review <旧批次终点> --from <起点> --repo <官方仓库路径>`，重新列出该段全部提交。用上游改动、当前实现和验收结果核实后再记入处置。",
      "日常查询可用 `vp run upstream:backlog list --status partial` 或 `vp run upstream:backlog list --search 47234`。搜索包含已解决条目。",
    ].join("\n\n") + "\n"
  );
}

function listEntries(data: Ledger, status: Item["status"] | undefined, term: string) {
  const needle = term.trim().toLowerCase();
  const entries = data.items.filter((entry) => {
    if (status !== undefined ? entry.status !== status : !needle && entry.status === "integrated")
      return false;
    return (
      !needle ||
      [
        entry.id,
        entry.area,
        entry.title,
        entry.current,
        entry.revisitWhen ?? "",
        ...entry.paths,
        ...entry.sources.flatMap(({ pr, commit }) => [pr === undefined ? "" : `#${pr}`, commit]),
      ].some((field) => field.toLowerCase().includes(needle))
    );
  });
  return (
    sections(entries, `https://github.com/${data.upstream}`).join("\n\n") || "没有匹配的条目。"
  );
}

interface UpstreamChange {
  readonly commit: string;
  readonly subject: string;
  readonly body: string;
  readonly paths: ReadonlyArray<string>;
}

export function parseGitLog(output: string): UpstreamChange[] {
  // A double NUL starts each commit. Git inserts one newline before that commit's first filename.
  return output
    .split(/\0\0(?=[a-f0-9]{40}\0)/)
    .filter(Boolean)
    .map((section) => {
      const [commit = "", subject = "", body = "", ...names] = section.split("\0");
      const paths = names
        .filter(Boolean)
        .map((path, index) => (index === 0 ? path.replace(/^\n/, "") : path));
      return { commit, subject, body, paths };
    });
}

export function relatedItems(change: UpstreamChange, items: ReadonlyArray<Item>) {
  const mentions = new Set(
    Array.from((change.subject + "\n" + change.body).matchAll(/#(\d+)\b/g), ([, number]) =>
      Number(number),
    ),
  );
  return items.filter(
    (entry) =>
      entry.status !== "integrated" &&
      (entry.sources.some(
        (ref) => ref.commit === change.commit || (ref.pr !== undefined && mentions.has(ref.pr)),
      ) ||
        change.paths.some((path) =>
          entry.paths.some((watched) =>
            watched.endsWith("/") ? path.startsWith(watched) : path === watched,
          ),
        )),
  );
}

const list = Command.make(
  "list",
  {
    status: Flag.Literals("status", statuses).pipe(Flag.optional),
    search: Flag.String("search").pipe(Flag.withDefault("")),
  },
  ({ status, search }) =>
    Effect.flatMap(readLedger, (data) =>
      Console.log(listEntries(data, Option.getOrUndefined(status), search)),
    ),
);

const saveIndex = Effect.fn("upstreamBacklog.write")(function* () {
  const data = yield* readLedger;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(yield* path.fromFileUrl(indexFile), renderIndex(data));
});
export const checkIndex = Effect.gen(function* () {
  const data = yield* readLedger;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if ((yield* fs.readFileString(yield* path.fromFileUrl(indexFile))) !== renderIndex(data)) {
    return yield* Effect.fail("待办索引与数据不同步。请运行 vp run upstream:backlog write。");
  }
  return data.items.length;
});

const review = Command.make(
  "review",
  {
    to: Argument.String("to"),
    from: Flag.String("from").pipe(Flag.optional),
    repo: Flag.String("repo").pipe(Flag.withDefault(".")),
  },
  ({ to, from, repo }) =>
    Effect.gen(function* () {
      const data = yield* readLedger;
      const resolve = (ref: string) =>
        git(repo, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).pipe(
          Effect.map((bytes) => bytes.toString().trim()),
        );
      const start = yield* resolve(Option.getOrElse(from, () => data.reviewedThrough.commit));
      const end = yield* resolve(to);
      yield* git(repo, ["merge-base", "--is-ancestor", start, end]);
      const log = yield* git(repo, [
        "log",
        "--reverse",
        "--topo-order",
        "--diff-merges=first-parent",
        "--no-renames",
        "--name-only",
        "-z",
        "--format=%x00%x00%H%x00%s%x00%b",
        `${start}..${end}`,
        "--",
      ]);
      const changes = parseGitLog(log.toString());
      yield* Console.log(
        `${start.slice(0, 8)} → ${end.slice(0, 8)}，共 ${changes.length} 笔官方提交。`,
      );
      for (const change of changes) {
        const related = relatedItems(change, data.items).map((entry) => entry.id);
        yield* Console.log(
          `${change.commit.slice(0, 12)}  ${change.subject}${related.length ? "\n  重看 " + related.join("、") : ""}`,
        );
      }
    }),
).pipe(Command.withDescription("对照下一批官方提交与已有待办。"));

const command = Command.make("upstream-backlog", {}, () =>
  Effect.flatMap(readLedger, (data) =>
    Console.log(
      [
        data.reviewedThrough.tag,
        statuses
          .map(
            (status) =>
              `${labels[status]} ${data.items.filter((entry) => entry.status === status).length}`,
          )
          .join(" · "),
        "vp run upstream:backlog list --status decision    （查看待决定项）",
        "vp run upstream:backlog list --search <关键词>    （查功能、PR 或提交号）",
      ].join("\n"),
    ),
  ),
).pipe(
  Command.withSubcommands([
    list,
    review,
    Command.make("write", {}, saveIndex),
    Command.make("check", {}, () =>
      Effect.flatMap(checkIndex, (count) =>
        Console.log(`待办数据和索引一致，共 ${count} 个功能条目。`),
      ),
    ),
  ]),
);
if (import.meta.main) {
  Command.run(command, { version: "1" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
