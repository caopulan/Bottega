import type { EnvironmentId } from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";

import type { WorkspaceEnvironment } from "../../state/workspaceModel";
import { environmentFilterMonogram, homeListFilterEnvironments } from "./home-list-filter-menu";

function environment(
  environmentId: string,
  environmentLabel: string,
  isEnabled: boolean,
): WorkspaceEnvironment {
  return {
    environmentId: environmentId as EnvironmentId,
    environmentLabel,
    displayUrl: "",
    isRelayManaged: false,
    isEnabled,
    isPinned: false,
    connectionState: isEnabled ? "connected" : "available",
    connectionError: null,
    connectionErrorTraceId: null,
  };
}

it("offers only switched-on environments, sorted by label", () => {
  expect(
    homeListFilterEnvironments([
      environment("env-studio", "Studio", true),
      environment("env-laptop", "Laptop", false),
      environment("env-desk", "Desk", true),
    ]),
  ).toEqual([
    { environmentId: "env-desk", label: "Desk", connectionState: "connected", isPinned: false },
    { environmentId: "env-studio", label: "Studio", connectionState: "connected", isPinned: false },
  ]);
});

it("keeps the machine suffix distinct in the compact device selector", () => {
  expect(environmentFilterMonogram("MacBook-M1")).toBe("M1");
  expect(environmentFilterMonogram("MacBook-M4")).toBe("M4");
  expect(environmentFilterMonogram("  Studio m2  ")).toBe("M2");
  expect(environmentFilterMonogram("Windows")).toBe("WS");
  expect(environmentFilterMonogram("Build Mac")).toBe("BM");
});
