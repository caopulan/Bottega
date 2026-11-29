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
