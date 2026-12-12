import { inferProjectTitleFromPath, resolveProjectPathForDispatch } from "./projects.ts";
import { describe, expect, it } from "vite-plus/test";

import { isScratchProject } from "./projects.ts";

describe("isScratchProject", () => {
  it.each([null, undefined])(
    "recognises a loaded scratch project when its environment offers no available root (%s)",
    (scratchWorkspaceRoot) => {
      const project = { workspaceRoot: "/remote/scratch", isScratch: true as const };

      expect(isScratchProject(project, scratchWorkspaceRoot)).toBe(true);
    },
  );

  it.each([
    "/Users/dev/.bottega/scratch/",
    "C:\\Users\\Dev\\.BOTTEGA\\Scratch\\",
    "/home/dev/.t3/scratch",
    "/home/dev/.t3-showai/scratch",
    "/home/dev/.t3-chunqiu/scratch",
  ])("recognises a managed scratch root before config arrives (%s)", (workspaceRoot) => {
    expect(isScratchProject({ title: "No project", workspaceRoot }, null)).toBe(true);
    expect(isScratchProject({ title: "Notes", workspaceRoot }, null)).toBe(false);
  });

  it("does not promote ordinary projects or folders inside scratch", () => {
    for (const workspaceRoot of [
      "/repo/scratch",
      "/repo/.bottega/scratch/thread",
      "/repo/.bottega/scratch-copy",
    ]) {
      expect(isScratchProject({ title: "No project", workspaceRoot }, undefined)).toBe(false);
    }
  });

  it("recognises a migrated scratch project alongside the current scratch root", () => {
    const scratchWorkspaceRoot = "/Users/dev/.t3-chunqiu/scratch";
    expect(
      isScratchProject(
        { title: "No project", workspaceRoot: "/Users/dev/.t3/scratch" },
        scratchWorkspaceRoot,
      ),
    ).toBe(true);
    expect(
      isScratchProject(
        { title: "No project", workspaceRoot: "/Users/dev/workspace/scratch" },
        scratchWorkspaceRoot,
      ),
    ).toBe(false);
  });
});

it("collapses dot segments in a typed home path so the project is not named ..", () => {
  const path = resolveProjectPathForDispatch("~/code/app/..", null);
  expect(path).toBe("~/code");
  expect(inferProjectTitleFromPath(path)).toBe("code");
  expect(resolveProjectPathForDispatch("~/code/./app/../lib/", null)).toBe("~/code/lib");
  expect(resolveProjectPathForDispatch("~/../shared", null)).toBe("~/../shared");
});

it("names a Windows share root after the share with either separator", () => {
  expect(inferProjectTitleFromPath(String.raw`\\server\share`)).toBe("share");
  expect(inferProjectTitleFromPath("//server/share")).toBe("share");
});
