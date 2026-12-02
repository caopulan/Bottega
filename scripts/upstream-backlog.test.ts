import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { checkIndex, ledgerProblems, parseGitLog, relatedItems } from "./upstream-backlog.ts";

const source = { pr: 47234, commit: "cb1ea9a21331e4430b6dd69df8198d771c02a092" } as const;
const project = {
  id: "project-moves",
  area: "项目",
  title: "移动会话",
  status: "decision",
  sources: [source],
  current: "等待决定。",
  revisitWhen: "工作目录选择方式改变。",
  paths: ["apps/server/src/project/", "apps/web/src/picker.tsx"],
} as const;

it("requires a single disposition per upstream source and a reason to revisit open entries", () => {
  expect(ledgerProblems([project])).toEqual([]);
  expect(
    ledgerProblems([{ ...project, sources: [source, { ...source, commit: "e".repeat(40) }] }]),
  ).toEqual([]);
  const problems = ledgerProblems([project, { ...project, id: "another-item", revisitWhen: "" }]);
  expect(problems.join("\n")).toContain(source.commit);
  expect(problems.join("\n")).toContain("#47234");
  expect(problems.join("\n")).toContain("缺少重看条件");
  expect(ledgerProblems([{ ...project, status: "integrated", revisitWhen: "" }])).toEqual([]);
});

it("reads NUL-delimited filenames unchanged and keeps commits with no changed files", () => {
  const next = "a".repeat(40);
  const changes = parseGitLog(
    `\0\0${source.commit}\0move\0body\0\napps/工作 区/a.ts\0docs/\nb.md \0\0\0${next}\0empty\0\0`,
  );
  expect(changes).toEqual([
    {
      commit: source.commit,
      subject: "move",
      body: "body",
      paths: ["apps/工作 区/a.ts", "docs/\nb.md "],
    },
    { commit: next, subject: "empty", body: "", paths: [] },
  ]);
  expect(parseGitLog("")).toEqual([]);
});

it("suggests open items by directory, exact filename or PR reference", () => {
  const another = { ...project, id: "already-moved", status: "integrated" as const };
  const items = [project, another];
  const change = {
    commit: "b".repeat(40),
    subject: "fix (#1)",
    body: "",
    paths: ["apps/server/src/project/child/lib.ts"],
  };
  expect(relatedItems(change, items)).toEqual([project]);
  expect(relatedItems({ ...change, paths: ["apps/web/src/picker.tsx"] }, items)).toEqual([project]);
  expect(
    relatedItems(
      { ...change, paths: ["apps/server/src/projects/a.ts", "apps/web/src/picker.tsx.bak"] },
      items,
    ),
  ).toEqual([]);
  expect(relatedItems({ ...change, paths: [], subject: "follow-up to #47234" }, items)).toEqual([
    project,
  ]);
  expect(relatedItems({ ...change, paths: [], body: "Follow-up to #47234." }, items)).toEqual([
    project,
  ]);
  expect(relatedItems({ ...change, paths: [], subject: "another issue #472345" }, items)).toEqual(
    [],
  );
});

it.effect("publishes an up-to-date index of the checked-in backlog", () =>
  checkIndex.pipe(Effect.asVoid, Effect.provide(NodeServices.layer)),
);
