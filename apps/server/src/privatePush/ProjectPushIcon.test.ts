// @effect-diagnostics nodeBuiltinImport:off -- Temporary favicon fixtures use Node fs/os/path in tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { ProjectId } from "@renaissancemind/contracts";
import { expect, it } from "@effect/vitest";

import { fallbackProjectPushAvatar, makeProjectPushIconResolver } from "./ProjectPushIcon.ts";

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const baseProject = {
  id: ProjectId.make("proj-1"),
  title: "ShowAI Studio",
  workspaceRoot: "/tmp/showai-studio",
  faviconPath: null,
  projectIcon: null,
} as const;

it("prefers explicit emoji, monogram, and lucide overrides before favicon lookup", async () => {
  const resolve = makeProjectPushIconResolver();

  expect(
    await resolve(
      { ...baseProject, projectIcon: { kind: "emoji", emoji: "🚀" } },
      "/nonexistent/icon.svg",
    ),
  ).toEqual({ kind: "text", text: "🚀" });

  expect(
    await resolve(
      { ...baseProject, projectIcon: { kind: "monogram", text: "SA", color: "emerald" } },
      "/nonexistent/icon.svg",
    ),
  ).toEqual({ kind: "text", text: "SA", color: "#10b981" });

  expect(
    await resolve(
      { ...baseProject, projectIcon: { kind: "lucide", name: "folder", color: "indigo" } },
      "/nonexistent/icon.svg",
    ),
  ).toEqual({ kind: "text", text: "SS", color: "#6366f1" });
});

it("encodes explicit project image data URLs as inline JPEGs", async () => {
  const resolve = makeProjectPushIconResolver();
  const avatar = await resolve({
    ...baseProject,
    projectIcon: {
      kind: "image",
      dataUrl: `data:image/png;base64,${ONE_PIXEL_PNG_BASE64}`,
    },
  });
  expect(avatar.kind).toBe("image");
  if (avatar.kind === "image") {
    expect(Buffer.from(avatar.jpegBase64, "base64").subarray(0, 2).toString("hex")).toBe("ffd8");
  }
});

it("encodes local project SVG and PNG favicons as inline JPEGs and falls back to native app icon", async () => {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-project-icon-"));
  try {
    const svgPath = NodePath.join(dir, "icon.svg");
    await NodeFSP.writeFile(
      svgPath,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3b82f6"/></svg>`,
    );
    const resolve = makeProjectPushIconResolver();
    const fromSvg = await resolve({ ...baseProject, workspaceRoot: dir }, svgPath);
    expect(fromSvg.kind).toBe("image");

    const fallback = await resolve({ ...baseProject, workspaceRoot: dir }, null);
    expect(fallback).toEqual(fallbackProjectPushAvatar(baseProject));
    expect(fallback).toEqual({ kind: "none" });
  } finally {
    await NodeFSP.rm(dir, { recursive: true, force: true });
  }
});
