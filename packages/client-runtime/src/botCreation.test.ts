import { EnvironmentId, ProjectId } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  botProjectChoices,
  botIdentityTemplates,
  newBotAppearance,
  pickableBotMascots,
} from "./botCreation.ts";
import type { EnvironmentProject } from "./state/models.ts";

const local = EnvironmentId.make("local"),
  remote = EnvironmentId.make("remote");
function project(
  id: string,
  title: string,
  workspaceRoot: string,
  overrides: Partial<EnvironmentProject> = {},
): EnvironmentProject {
  return {
    id: ProjectId.make(id),
    environmentId: local,
    title,
    workspaceRoot,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    defaultModelSelection: null,
    repositoryIdentity: null,
    scripts: [],
    ...overrides,
  };
}
describe("Bot creation", () => {
  it("searches the full project catalog on the selected computer and keeps existing archive bindings editable", () => {
    const current = Array.from({ length: 28 }, (_, i) =>
      project("p" + i, "项目 " + i, "/work/repo-" + i),
    );
    const hidden = [".t3", ".t3-showai", ".t3-chunqiu"].map((dir, i) =>
      project("s" + i, "No project", "/home/" + dir + "/scratch"),
    );
    const archive = project("archive", "Earlier", "/a", { archivedAt: "2026-12-03T12:00:00Z" });
    const named = project("named", "No project", "/home/named-project");
    const other = project("else", "Other computer", "/work/repo-27", { environmentId: remote });
    const customScratch = project("custom", "Scratch", "/custom/scratch");
    const rows = [...current, ...hidden, archive, named, other, customScratch];
    expect(
      botProjectChoices(rows, local, "/custom/scratch", [])
        .map((p) => p.id)
        .sort(),
    ).toEqual([...current, named].map((p) => p.id).sort());
    expect(botProjectChoices(rows, local, "/custom/scratch", [current[0]!.id], "REPO-27")).toEqual([
      current[27],
    ]);
    expect(botProjectChoices(rows, local, "/custom/scratch", [archive.id], "Earlier")).toEqual([
      archive,
    ]);
    expect(botProjectChoices(rows, remote, null, [])).toEqual([other]);
  });
  it("keeps the picture stable for the same new bot and offers every template", () => {
    expect(pickableBotMascots).toContain(newBotAppearance("a").mascot);
    expect(newBotAppearance("a")).toEqual(newBotAppearance("a"));
    expect(new Set(botIdentityTemplates.map((t) => t.id)).size).toBe(24);
  });
});
