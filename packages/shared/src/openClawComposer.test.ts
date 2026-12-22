import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId } from "@renaissancemind/contracts";
import type { OpenClawDirectory } from "@renaissancemind/contracts";
import { formatComposerContextReference } from "./composerContextReferences.ts";
import {
  openClawComposerRecord,
  openClawComposerTargets,
  projectBotDispatchBlock,
  projectBotDraftSignature,
  type ProjectBotDispatchContext,
  openClawComposerRoute,
  openClawDirectoryComposerRecords,
  openClawComposerText,
  resolveOpenClawComposerSources,
} from "./openClawComposer.ts";

describe("OpenClaw composer targets", () => {
  it("keeps multiple structured targets in order and drops deleted chips", () => {
    const first = openClawComposerRecord({
      label: "Planner",
      environmentId: EnvironmentId.make("local"),
      bindingId: "gateway",
      agentId: "planner",
    });
    const second = openClawComposerRecord({
      label: "Reviewer",
      environmentId: EnvironmentId.make("local"),
      bindingId: "gateway",
      agentId: "reviewer",
    });
    const text = `${formatComposerContextReference(first)} ${formatComposerContextReference(second)} review this`;
    expect(openClawComposerTargets(text, [first, second]).map((target) => target.agentId)).toEqual([
      "planner",
      "reviewer",
    ]);
    expect(openClawComposerTargets(text, [first]).map((target) => target.agentId)).toEqual([
      "planner",
    ]);
    expect(
      openClawComposerTargets(text.replace(formatComposerContextReference(first), ""), [
        first,
        second,
      ]).map((target) => target.agentId),
    ).toEqual(["reviewer"]);
    expect(openClawComposerTargets("@Planner review this", [first])).toEqual([]);
    expect(openClawComposerText(text)).toBe("@Planner @Reviewer review this");
    expect(openClawComposerText(formatComposerContextReference(first) + "继续")).toBe(
      "@Planner 继续",
    );
  });

  it("deduplicates a target and preserves its room member identity", () => {
    const record = openClawComposerRecord({
      label: "Planner",
      bindingId: "gateway",
      agentId: "planner",
      memberId: "member-1",
    });
    const chip = formatComposerContextReference(record);
    expect(openClawComposerTargets(`${chip} ${chip}`, [record])).toMatchObject([
      { memberId: "member-1", agentId: "planner" },
    ]);
  });

  it("restores recipients from persisted chips and never falls through with a missing Bot", () => {
    const environmentId = EnvironmentId.make("local");
    const directory = {
      state: "ready",
      auth: null,
      bindingId: "gateway",
      url: null,
      consoleUrl: null,
      publicConsoleUrl: null,
      detail: null,
      scopes: [],
      agents: [
        { id: "planner", name: "Planner" },
        { id: "reviewer", name: "Reviewer" },
      ],
    } satisfies typeof OpenClawDirectory.Type;
    const first = openClawComposerRecord({
      label: "Planner",
      environmentId,
      bindingId: "gateway",
      agentId: "planner",
    });
    const second = openClawComposerRecord({
      label: "Reviewer",
      environmentId,
      bindingId: "gateway",
      agentId: "reviewer",
    });
    const draft = `${formatComposerContextReference(first)} ${formatComposerContextReference(second)} review this`;
    expect(openClawDirectoryComposerRecords(draft, environmentId, directory)).toEqual([
      first,
      second,
    ]);
    expect(openClawComposerRoute(draft, environmentId, directory)).toEqual({
      kind: "bots",
      targets: [first, second],
      text: "@Planner @Reviewer review this",
    });
    expect(openClawComposerRoute(draft, environmentId, undefined)).toEqual({ kind: "unavailable" });
    expect(
      openClawComposerRoute(draft, environmentId, { ...directory, agents: [directory.agents[0]!] }),
    ).toEqual({ kind: "unavailable" });
    expect(openClawComposerRoute(draft, EnvironmentId.make("other"), directory)).toEqual({
      kind: "unavailable",
    });
    expect(openClawComposerRoute("@Planner review this", environmentId, directory)).toEqual({
      kind: "coding",
    });
  });
});

describe("sending from a project composer", () => {
  const environmentId = EnvironmentId.make("local");
  const planner = openClawComposerRecord({
    environmentId,
    bindingId: "gw",
    agentId: "planner",
    label: "Planner",
  });
  const reviewer = openClawComposerRecord({
    environmentId,
    bindingId: "gw",
    agentId: "reviewer",
    label: "Reviewer",
  });
  const good: ProjectBotDispatchContext = {
    persistedThread: true,
    writable: true,
    online: true,
    resolving: false,
    editing: false,
    attachmentCount: 0,
    canSend: true,
    canCreateRoom: true,
    roomState: "ready",
    directUploads: true,
    roomUploads: true,
  };
  const one = { kind: "bots" as const, targets: [planner], text: "Review" };
  const room = { ...one, targets: [planner, reviewer] };
  it("preserves citation-free coding, identifies drafts, and blocks stale or read-only bot routes before sending", () => {
    expect(projectBotDispatchBlock({ kind: "coding" }, { ...good, writable: false })).toBeNull();
    expect(
      projectBotDispatchBlock({ kind: "unavailable" }, { ...good, persistedThread: false }),
    ).toBe("thread");
    expect(projectBotDispatchBlock({ kind: "unavailable" }, { ...good, resolving: true })).toBe(
      "loading",
    );
    expect(projectBotDispatchBlock({ kind: "unavailable" }, good)).toBe("unavailable");
    for (const route of [one, room]) {
      expect(projectBotDispatchBlock(route, good)).toBeNull();
      expect(projectBotDispatchBlock(route, { ...good, writable: false })).toBe("readOnly");
      expect(projectBotDispatchBlock(route, { ...good, canSend: false })).toBe("readOnly");
      expect(projectBotDispatchBlock(route, { ...good, online: false })).toBe("offline");
      expect(projectBotDispatchBlock(route, { ...good, editing: true })).toBe("editing");
    }
  });
  it("routes both single-bot and multi-bot mentions through collaboration room capabilities", () => {
    const old = { ...good, roomUploads: false, directUploads: false };
    for (const route of [one, room]) {
      expect(projectBotDispatchBlock(route, old)).toBeNull();
      expect(projectBotDispatchBlock(route, { ...old, attachmentCount: 1 })).toBe("attachments");
      expect(projectBotDispatchBlock(route, { ...good, roomState: "missing" })).toBe("room");
      expect(projectBotDispatchBlock(route, { ...good, canCreateRoom: false })).toBe("room");
      expect(
        projectBotDispatchBlock(route, {
          ...good,
          attachmentCount: 1,
          roomUploads: false,
          directUploads: true,
        }),
      ).toBe("attachments");
      expect(
        projectBotDispatchBlock(route, {
          ...good,
          attachmentCount: 1,
          roomUploads: true,
          directUploads: false,
        }),
      ).toBeNull();
    }
  });
  it("retains a newer draft when text or just attachments changed during delivery", () => {
    const sent = projectBotDraftSignature("Review", [{ id: "one" }]);
    expect(sent).toBe(projectBotDraftSignature("Review", [{ id: "one" }]));
    expect(sent).not.toBe(projectBotDraftSignature("Review again", [{ id: "one" }]));
    expect(sent).not.toBe(projectBotDraftSignature("Review", [{ id: "one" }, { id: "two" }]));
    expect(sent).not.toBe(projectBotDraftSignature("Review", [{ id: "two" }]));
  });

  it("resolves linked-environment Bot mentions from a Coding Session without a local Gateway", () => {
    const m4 = EnvironmentId.make("env-m4-workstation");
    const m1 = EnvironmentId.make("env-m1-gateway");
    const remoteArchitect = openClawComposerRecord({
      environmentId: m1,
      bindingId: "gw-m1",
      agentId: "architect",
      label: "Architect",
    });
    const draft = `${formatComposerContextReference(remoteArchitect)} check this workstation branch`;
    const m4Source = {
      environmentId: m4,
      directory: {
        state: "unconfigured" as const,
        auth: null,
        bindingId: null,
        url: null,
        consoleUrl: null,
        publicConsoleUrl: null,
        detail: null,
        scopes: [],
        agents: [],
      },
      resolving: false,
      canSend: false,
      roomState: "offline" as const,
      roomUploads: false,
    };
    const m1Source = {
      environmentId: m1,
      directory: {
        state: "ready" as const,
        auth: "token" as const,
        bindingId: "gw-m1",
        url: "ws://100.64.0.1:18789",
        consoleUrl: null,
        publicConsoleUrl: null,
        detail: null,
        scopes: ["operator.write"],
        agents: [{ id: "architect", name: "Architect" }],
      },
      resolving: false,
      canSend: true,
      roomState: "ready" as const,
      roomUploads: true,
    };
    const resolved = resolveOpenClawComposerSources(draft, m4, [m4Source, m1Source]);
    expect(resolved.route).toEqual({
      kind: "bots",
      targets: [remoteArchitect],
      text: "@Architect check this workstation branch",
    });
    expect(resolved.canSend).toBe(true);
    expect(resolved.roomState).toBe("ready");
    expect(resolved.roomUploads).toBe(true);
    expect(
      projectBotDispatchBlock(resolved.route, {
        ...good,
        resolving: resolved.resolving,
        canSend: resolved.canSend,
        roomState: resolved.roomState,
        roomUploads: resolved.roomUploads,
        attachmentCount: 1,
      }),
    ).toBeNull();
  });
});
