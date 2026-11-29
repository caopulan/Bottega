import { beforeEach, expect, it } from "vite-plus/test";

import { useProjectSelectionStore } from "./projectSelectionStore";

beforeEach(() => {
  useProjectSelectionStore.getState().clearSelection();
});

it("selects individual projects and a range for bulk group assignment", () => {
  const store = useProjectSelectionStore.getState();
  store.toggleProject("project-a");
  store.toggleProject("project-b");
  expect([...useProjectSelectionStore.getState().selectedProjectKeys]).toEqual([
    "project-a",
    "project-b",
  ]);

  store.rangeSelectTo("project-d", ["project-a", "project-b", "project-c", "project-d"]);
  expect([...useProjectSelectionStore.getState().selectedProjectKeys]).toEqual([
    "project-a",
    "project-b",
    "project-c",
    "project-d",
  ]);

  store.toggleProject("project-b");
  expect([...useProjectSelectionStore.getState().selectedProjectKeys]).toEqual([
    "project-a",
    "project-c",
    "project-d",
  ]);
});
