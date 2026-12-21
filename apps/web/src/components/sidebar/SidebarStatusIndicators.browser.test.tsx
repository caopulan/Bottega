import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@renaissancemind/client-runtime/state/shell";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@renaissancemind/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { useUiStateStore } from "../../uiStateStore";
import { act, render } from "../../../test/render";
import {
  __setClientSettingsForTests,
  getClientSettings,
  updateClientSettings,
} from "../../hooks/useSettings";
import { makeThreadFixture } from "../../test-fixtures";
import type { ThreadRouteTarget } from "../../threadRoutes";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarStatusIndicators } from "./SidebarStatusIndicators";

const envId = EnvironmentId.make("env-local");
const remoteEnvId = EnvironmentId.make("env-remote");
const projAlphaId = ProjectId.make("proj-alpha");
const projBetaId = ProjectId.make("proj-beta");

const projectAlpha: EnvironmentProject = {
  environmentId: envId,
  id: projAlphaId,
  title: "Bottega",
  workspaceRoot: "/workspace/bottega",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
  pinnedAt: null,
  autoPull: false,
  defaultThreadEnvMode: null,
  faviconPath: null,
  projectIcon: null,
  trackedFolders: [],
};

const projectBeta: EnvironmentProject = {
  environmentId: remoteEnvId,
  id: projBetaId,
  title: "Design System",
  workspaceRoot: "/workspace/design-system",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
  pinnedAt: null,
  autoPull: false,
  defaultThreadEnvMode: null,
  faviconPath: null,
  projectIcon: null,
  trackedFolders: [],
};

const mocks = vi.hoisted(() => ({
  threads: [] as ReadonlyArray<EnvironmentThreadShell>,
  projects: [] as ReadonlyArray<EnvironmentProject>,
  shownTarget: null as ThreadRouteTarget | null,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("../../state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/entities")>()),
  useQuietThreadShells: () => mocks.threads,
  useDelegatedUnderParent: () => new Set<string>(),
  useProjects: () => mocks.projects,
}));

vi.mock("../../hooks/useSidebarProjectGroups", () => ({
  useSidebarProjectGroups: () =>
    mocks.projects.map((project) => ({
      projectKey: `${project.environmentId}:${project.id}`,
      displayName: project.title,
      memberProjects: [project],
    })),
}));

vi.mock("../../hooks/useShownThreadRouteTarget", () => ({
  useShownThreadRouteTarget: () => ({ shownTarget: mocks.shownTarget, modalOpen: false }),
}));

describe("SidebarStatusIndicators", () => {
  it("renders status count badges, shows sessions on hover, and locates on click", async () => {
    using cleanup = new DisposableStack();
    const settings = getClientSettings();
    cleanup.defer(() => __setClientSettingsForTests(settings));
    __setClientSettingsForTests({
      ...settings,
      environmentAvatars: { [remoteEnvId]: { kind: "windows" } },
    });
    mocks.projects = [projectAlpha, projectBeta];
    mocks.shownTarget = {
      kind: "server",
      threadRef: { environmentId: envId, threadId: ThreadId.make("thread-working-1") },
    };
    mocks.threads = [
      makeThreadFixture({
        environmentId: envId,
        id: ThreadId.make("thread-working-1"),
        projectId: projAlphaId,
        title: "Refactor WebSocket sync",
        updatedAt: "2026-01-01T01:30:00.000Z",
        runtime: {
          status: "running",
          providerName: "codex",
          providerInstanceId: ProviderInstanceId.make("codex"),
          activeRunId: RunId.make("run-1"),
          activityStartedAt: "2026-01-01T01:25:00.000Z",
          updatedAt: "2026-01-01T01:30:00.000Z",
          lastError: null,
        },
      }),
      makeThreadFixture({
        environmentId: remoteEnvId,
        id: ThreadId.make("thread-working-2"),
        projectId: projBetaId,
        title: "Audit color contrast tokens",
        updatedAt: "2026-01-01T01:20:00.000Z",
        runtime: {
          status: "running",
          providerName: "codex",
          providerInstanceId: ProviderInstanceId.make("codex"),
          activeRunId: RunId.make("run-2"),
          activityStartedAt: "2026-01-01T01:15:00.000Z",
          updatedAt: "2026-01-01T01:20:00.000Z",
          lastError: null,
        },
      }),
      makeThreadFixture({
        environmentId: envId,
        id: ThreadId.make("thread-approval-1"),
        projectId: projAlphaId,
        title: "Run database migration",
        updatedAt: "2026-01-01T01:28:00.000Z",
        runtime: null,
        hasPendingApprovals: true,
      }),
    ];

    const onLocateThread = vi.fn();

    await using _screen = await render(
      <SidebarProvider>
        <div className="flex h-screen items-end p-8">
          <ul className="flex items-center gap-1">
            <SidebarStatusIndicators onLocateThread={onLocateThread} />
          </ul>
        </div>
      </SidebarProvider>,
    );

    const workingBadge = page.getByTestId("sidebar-status-badge-working");
    const attentionBadge = page.getByTestId("sidebar-status-badge-attention");

    await expect.element(workingBadge).toBeVisible();
    await expect.element(workingBadge).toHaveTextContent("2");
    await expect.element(attentionBadge).toBeVisible();
    await expect.element(attentionBadge).toHaveTextContent("1");

    const initial = useUiStateStore.getState();
    cleanup.defer(() => useUiStateStore.setState(initial, true));
    await act(() => useUiStateStore.setState({ sidebarExcludedEnvironmentIds: [remoteEnvId] }));
    await expect.element(workingBadge).toHaveTextContent("1");
    await act(() => useUiStateStore.setState({ sidebarExcludedEnvironmentIds: [] }));
    await expect.element(workingBadge).toHaveTextContent("2");
    await userEvent.hover(workingBadge);

    const card = page.getByTestId("sidebar-status-card-working");
    await expect.element(card).toBeVisible();
    await expect.element(card.getByText("Bottega", { exact: true })).toBeVisible();
    await expect.element(card.getByText("Refactor WebSocket sync", { exact: true })).toBeVisible();
    await expect.element(card.getByText("Design System", { exact: true })).toBeVisible();
    await expect
      .element(card.getByText("Audit color contrast tokens", { exact: true }))
      .toBeVisible();

    const localRow = card.getByTestId("sidebar-status-session-thread-working-1");
    const remoteRow = card.getByTestId("sidebar-status-session-thread-working-2");
    await expect.element(localRow).toHaveClass("bg-sidebar-row-active");
    await expect.element(remoteRow).not.toHaveClass("bg-sidebar-row-active");
    expect(localRow.element().querySelector("[data-environment-avatar]")).toBeNull();
    expect(
      remoteRow.element().querySelector(`[data-environment-avatar="${remoteEnvId}"]`),
    ).not.toBeNull();
    await userEvent.click(remoteRow);

    expect(onLocateThread).toHaveBeenCalledTimes(1);
    expect(onLocateThread).toHaveBeenCalledWith(
      { environmentId: remoteEnvId, threadId: ThreadId.make("thread-working-2") },
      "working",
    );
  });

  it("supports compact summary mode, category filtering, flow toggle, empty zero ring, and hiding", async () => {
    using cleanup = new DisposableStack();
    const settings = getClientSettings();
    cleanup.defer(() => __setClientSettingsForTests(settings));
    mocks.projects = [projectAlpha];
    mocks.shownTarget = null;
    mocks.threads = [
      makeThreadFixture({
        environmentId: envId,
        id: ThreadId.make("thread-working-1"),
        projectId: projAlphaId,
        title: "Refactor WebSocket sync",
        updatedAt: "2026-01-01T01:30:00.000Z",
        runtime: {
          status: "running",
          providerName: "codex",
          providerInstanceId: ProviderInstanceId.make("codex"),
          activeRunId: RunId.make("run-1"),
          activityStartedAt: "2026-01-01T01:25:00.000Z",
          updatedAt: "2026-01-01T01:30:00.000Z",
          lastError: null,
        },
      }),
      makeThreadFixture({
        environmentId: envId,
        id: ThreadId.make("thread-approval-1"),
        projectId: projAlphaId,
        title: "Run database migration",
        updatedAt: "2026-01-01T01:28:00.000Z",
        runtime: null,
        hasPendingApprovals: true,
      }),
    ];

    __setClientSettingsForTests({
      ...settings,
      sidebarStatusRingMode: "compact",
      sidebarStatusRingGroups: {},
      sidebarStatusRingFlow: false,
      sidebarStatusRingShowEmpty: false,
    });

    const onLocateThread = vi.fn();

    await using _screen = await render(
      <SidebarProvider>
        <div className="flex h-screen items-end p-8">
          <ul className="flex items-center gap-1">
            <SidebarStatusIndicators onLocateThread={onLocateThread} />
          </ul>
        </div>
      </SidebarProvider>,
    );

    const summaryBadge = page.getByTestId("sidebar-status-badge-summary");
    await expect.element(summaryBadge).toBeVisible();
    await expect.element(summaryBadge).toHaveTextContent("2");
    await expect.element(summaryBadge).toHaveAttribute("data-status-tone", "attention");
    expect(summaryBadge.element().hasAttribute("data-status-flow")).toBe(false);

    await userEvent.hover(summaryBadge);
    const summaryCard = page.getByTestId("sidebar-status-card-summary");
    await expect.element(summaryCard).toBeVisible();
    await userEvent.click(summaryCard.getByTestId("sidebar-status-session-thread-approval-1"));
    expect(onLocateThread).toHaveBeenCalledWith(
      { environmentId: envId, threadId: ThreadId.make("thread-approval-1") },
      "attention",
    );

    await act(() => {
      updateClientSettings({
        sidebarStatusRingMode: "auto",
        sidebarStatusRingGroups: { working: false, attention: false },
        sidebarStatusRingShowEmpty: true,
      });
    });
    const emptyBadge = page.getByTestId("sidebar-status-badge-empty");
    await expect.element(emptyBadge).toBeVisible();
    await expect.element(emptyBadge).toHaveTextContent("0");

    await act(() => {
      updateClientSettings({
        sidebarStatusRingMode: "hidden",
        sidebarStatusRingShowEmpty: true,
      });
    });
    expect(document.querySelector('[data-testid="sidebar-status-indicators"]')).toBeNull();
  });
});
