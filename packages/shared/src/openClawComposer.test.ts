import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId } from "@t3tools/contracts";
import type { OpenClawDirectory } from "@t3tools/contracts";
import { formatComposerContextReference } from "./composerContextReferences.ts";
import {
  openClawComposerRecord,
  openClawComposerTargets,
  openClawComposerRoute,
  openClawDirectoryComposerRecords,
  openClawComposerText,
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
