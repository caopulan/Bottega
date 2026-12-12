import type { EnvironmentId } from "@renaissancemind/contracts";
import { RegistryContext } from "@effect/atom-react";
import { AsyncResult, type Atom } from "effect/reactivity";
import { act, useContext, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import type { Preferences } from "../../persistence/mobile-preferences";
import { mobilePreferencesAtom } from "../../state/preferences";

const harness = vi.hoisted(() => ({ saved: [] as unknown[] }));

vi.mock("../../state/preferences", async () => {
  const { Atom, AsyncResult } = await import("effect/reactivity");
  return { saveMobilePreferences: {}, mobilePreferencesAtom: Atom.make(AsyncResult.success({})) };
});
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => async (value: unknown) => {
    harness.saved.push(value);
    return { _tag: "Success", value: undefined };
  },
}));

import {
  HomeListOptionsProvider,
  useHomeListOptions,
  useRevealSubmittedThread,
} from "./home-list-options";

const ENVIRONMENT = "env-1" as EnvironmentId;
const AVAILABLE = new Set([ENVIRONMENT]);

it("saves the environment and clears legacy project scope", async () => {
  harness.saved = [];
  let controls: ReturnType<typeof useHomeListOptions> | undefined;
  function Probe() {
    const result = useHomeListOptions(AVAILABLE);
    useLayoutEffect(() => {
      controls = result;
    });
    return null;
  }

  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <HomeListOptionsProvider
        projectGroupingMode="repository"
        savedFilters={{ environmentId: null, projectKey: "env-1:old-project" }}
      >
        <Probe />
      </HomeListOptionsProvider>,
    ),
  );
  act(() => {
    controls!.setSelectedEnvironmentId(ENVIRONMENT);
    controls!.setSelectedCustomGroupId("group-a");
  });

  expect(harness.saved.at(-1)).toEqual({
    threadListFilters: {
      environmentId: ENVIRONMENT,
      projectKey: null,
      customGroupId: "group-a",
    },
  });
  expect(controls!.options.selectedEnvironmentId).toBe(ENVIRONMENT);
  expect(controls!.options.selectedCustomGroupId).toBe("group-a");
  act(() => root.unmount());
});

it("reveals a submission on another machine without clearing filters that already include it", async () => {
  harness.saved = [];
  const other = "env-2" as EnvironmentId;
  const available = new Set([ENVIRONMENT, other]);
  let controls: ReturnType<typeof useHomeListOptions>;
  let reveal: ReturnType<typeof useRevealSubmittedThread>;
  function Probe() {
    controls = useHomeListOptions(available);
    reveal = useRevealSubmittedThread();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <HomeListOptionsProvider
        projectGroupingMode="repository"
        savedFilters={{ environmentId: ENVIRONMENT, projectKey: null, customGroupId: "group-a" }}
      >
        <Probe />
      </HomeListOptionsProvider>,
    ),
  );
  const project = {
    environmentId: ENVIRONMENT,
    customGroupId: "group-a",
    groupedCustomGroupId: "group-a",
    folderKey: "repo",
  };
  act(() => reveal(project));
  expect(harness.saved).toHaveLength(0);
  act(() => reveal({ ...project, environmentId: other, customGroupId: null }));
  expect(controls!.options.selectedEnvironmentId).toBeNull();
  expect(controls!.options.selectedCustomGroupId).toBe("group-a");
  act(() =>
    reveal({
      environmentId: other,
      customGroupId: null,
      groupedCustomGroupId: null,
      folderKey: null,
    }),
  );
  expect(controls!.options.selectedCustomGroupId).toBeNull();
  expect(harness.saved.at(-1)).toEqual({
    threadListFilters: { environmentId: null, projectKey: null, customGroupId: null },
  });
  act(() => root.unmount());
});

it("opens only the submitted folder or the working section and preserves later folder edits", async () => {
  harness.saved = [];
  let submit: (preferences: Preferences) => void;
  function Probe() {
    const registry = useContext(RegistryContext);
    const reveal = useRevealSubmittedThread();
    useLayoutEffect(() => {
      submit = (preferences) => {
        registry.set(
          mobilePreferencesAtom as Atom.Writable<AsyncResult.Success<Preferences, never>>,
          AsyncResult.success(preferences),
        );
        reveal({
          environmentId: ENVIRONMENT,
          customGroupId: null,
          groupedCustomGroupId: null,
          folderKey: "target",
        });
      };
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <HomeListOptionsProvider projectGroupingMode="repository">
        <Probe />
      </HomeListOptionsProvider>,
    ),
  );
  act(() => submit({ collapsedProjectGroups: ["other"] }));
  expect(harness.saved).toHaveLength(0);
  act(() => submit({ collapsedProjectGroups: ["other", "target"] }));
  const patch = harness.saved.at(-1) as { transform: (p: Preferences) => Partial<Preferences> };
  expect(patch.transform({ collapsedProjectGroups: ["other", "target", "later"] })).toEqual({
    collapsedProjectGroups: ["other", "later"],
  });
  act(() => submit({ workingShelfEnabled: true, collapsedProjectGroups: ["target"] }));
  expect(harness.saved.at(-1)).toEqual({ threadListWorkingShelfExpanded: true });
  act(() => submit({ workingShelfEnabled: true, threadListWorkingShelfExpanded: true }));
  expect(harness.saved).toHaveLength(2);
  act(() => root.unmount());
});
