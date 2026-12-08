import { page, userEvent } from "vite-plus/test/browser";
import { EnvironmentId, ProjectId } from "@renaissancemind/contracts";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@renaissancemind/shared/keybindings";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";

const selectedIssue = {
  who: "all",
  status: "open",
  selectedEnvironmentId: "env-1",
  selectedProjectId: "project-1",
  tracker: "github",
  scope: "owner/repo",
  key: "7",
} as const;
const state = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => state.navigate) as never,
  useSearch: (() => selectedIssue) as never,
}));
vi.mock(import("~/state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await original()),
    primaryServerKeybindingsAtom: Atom.make(DEFAULT_RESOLVED_KEYBINDINGS) as never,
  };
});
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      {
        environmentId: "env-1",
        label: "Local",
        serverConfig: { environment: { capabilities: { issues: true } } },
      },
    ],
  })) as never,
  useIssuesSupported: () => true,
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => [],
}));
vi.mock(import("~/state/issues"), async (original) => ({
  ...(await original()),
  useIssueFilterCandidates: () => ({
    labels: [
      { name: "bug", color: "d73a4a", description: null },
      { name: "docs", color: "0075ca", description: null },
    ],
    assignees: [
      { id: "1", login: "alice", name: null, avatarUrl: null },
      { id: "2", login: "julius", name: null, avatarUrl: null },
    ],
    error: null,
    isPending: false,
    truncated: false,
  }),
  useIssueList: (() => ({
    answers: [],
    isPending: false,
    error: null,
    refresh: () => {},
    reload: () => {},
    retry: () => {},
  })) as never,
}));

import {
  ISSUES_PANEL_REF,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { IssuesPage } from "./IssuesPage";
import { IssueFiltersMenu } from "./IssueListFilterPickers";

function setup() {
  state.navigate.mockReset();
  useRightPanelStore.setState({ byThreadKey: {}, userActionRevisionByThreadKey: {} });
}

const panelSurfaces = () =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ISSUES_PANEL_REF).surfaces;

describe("IssuesPage shortcuts", () => {
  it("closes the active issue tab on the right panel close shortcut", async () => {
    setup();
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using _screen = await render(<IssuesPage />);
    expect(panelSurfaces()).toHaveLength(1);

    await act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "w", ctrlKey: true, bubbles: true, cancelable: true }),
      );
    });

    expect(panelSurfaces()).toEqual([]);
    expect(state.navigate).toHaveBeenCalledOnce();
    expect(state.navigate).toHaveBeenCalledWith({ search: { who: "all", status: "open" } });
  });
});

describe("IssueFiltersMenu keyboard focus", () => {
  it("focuses the Labels and Assignee search inputs when opened from the keyboard", async () => {
    const onLabels = vi.fn();
    const onAssignee = vi.fn();
    const Icon = () => null;
    await using screen = await render(
      <IssueFiltersMenu
        state="open"
        stateOptions={[{ value: "open", label: "Open", Icon }]}
        onState={() => {}}
        involvement="all"
        involvementOptions={[{ value: "all", label: "All", Icon }]}
        onInvolvement={() => {}}
        scopes={[]}
        labels={[]}
        onLabels={onLabels}
        assignee={undefined}
        onAssignee={onAssignee}
        projects={[]}
        hiddenProjects={new Set()}
        onHiddenProjects={() => {}}
      />,
      { router: false },
    );

    const filtersButton = screen.getByRole("button", { name: "Filters" });
    filtersButton.element().focus();
    await userEvent.keyboard("{Enter}");

    const labelsTrigger = page.getByRole("menuitem", { name: /Labels/ });
    const assigneeTrigger = page.getByRole("menuitem", { name: /Assignee/ });
    await expect.element(labelsTrigger).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.element(labelsTrigger).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");

    const labelsSearch = page.getByPlaceholder("Search labels");
    await expect.element(labelsSearch).toHaveFocus();
    await userEvent.keyboard("docs");
    await expect.element(page.getByRole("menuitemcheckbox", { name: /docs/ })).toBeVisible();
    await expect
      .element(page.getByRole("menuitemcheckbox", { name: /bug/ }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await vi.waitFor(() => {
      expect(onLabels).toHaveBeenLastCalledWith(["docs"]);
    });

    await userEvent.keyboard("{Escape}");
    await expect.element(labelsTrigger).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{Enter}");

    const assigneeSearch = page.getByPlaceholder("Search people");
    await expect.element(assigneeSearch).toHaveFocus();
    await userEvent.keyboard("jul");
    await expect.element(page.getByRole("menuitemradio", { name: /julius/ })).toBeVisible();
    await expect
      .element(page.getByRole("menuitemradio", { name: /alice/ }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await vi.waitFor(() => {
      expect(onAssignee).toHaveBeenLastCalledWith("julius");
    });

    await userEvent.keyboard("{Escape}");
    await expect.element(assigneeTrigger).toHaveFocus();
  });

  it("focuses the Projects search input when opened from the keyboard", async () => {
    const environmentId = EnvironmentId.make("env-1");
    const onHiddenProjects = vi.fn();
    const Icon = () => null;
    const projects = Array.from({ length: 9 }, (_, index) => ({
      id: ProjectId.make(`project-${index + 1}`),
      environmentId,
      title: `proj-${index + 1}`,
      workspaceRoot: `/work/proj-${index + 1}`,
    }));
    await using screen = await render(
      <IssueFiltersMenu
        state="open"
        stateOptions={[{ value: "open", label: "Open", Icon }]}
        onState={() => {}}
        involvement="all"
        involvementOptions={[{ value: "all", label: "All", Icon }]}
        onInvolvement={() => {}}
        scopes={[]}
        labels={[]}
        onLabels={() => {}}
        assignee={undefined}
        onAssignee={() => {}}
        projects={projects}
        hiddenProjects={new Set()}
        onHiddenProjects={onHiddenProjects}
      />,
      { router: false },
    );

    const filtersButton = screen.getByRole("button", { name: "Filters" });
    filtersButton.element().focus();
    await userEvent.keyboard("{Enter}");

    const projectsTrigger = page.getByRole("menuitem", { name: /Projects/ });
    await expect.element(projectsTrigger).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.element(projectsTrigger).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");

    const projectsSearch = page.getByPlaceholder("Search projects");
    await expect.element(projectsSearch).toHaveFocus();
    await userEvent.keyboard("proj-9");
    await expect.element(projectsSearch).toHaveValue("proj-9");
    await expect.element(page.getByRole("menuitemcheckbox", { name: /proj-9/ })).toBeVisible();
    await expect
      .element(page.getByRole("menuitemcheckbox", { name: /proj-1/ }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(onHiddenProjects).toHaveBeenLastCalledWith([
      [environmentId, ProjectId.make("project-9")],
    ]);

    await userEvent.keyboard("{Escape}");
    await expect.element(projectsTrigger).toHaveFocus();
  });
});
