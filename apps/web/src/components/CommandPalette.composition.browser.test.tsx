import * as Cause from "effect/Cause";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@renaissancemind/shared/keybindings";
import { DEFAULT_CLIENT_SETTINGS } from "@renaissancemind/contracts/settings";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
  EnvironmentId,
  ProjectId,
  ThreadId,
  type ScopedProjectRef,
  type ScopedThreadRef,
} from "@renaissancemind/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import appCss from "../index.css?inline";
import { act, render } from "../../test/render";
import { CommandPalette } from "./CommandPalette";
import { retainThreadOverlaysForThread } from "./chat/threadOverlayRetention";
import { toastManager } from "./ui/toast";
import { openCommandPalette } from "../commandPaletteBus";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@renaissancemind/client-runtime/environment";
import { filesystemEnvironment } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import {
  canMoveThreadWorkspaceAtom,
  openThreadWorkspaceDialog,
  threadWorkspaceDialogAtom,
} from "../state/threadWorkspace";
import { AppAtomRegistryProvider } from "../rpc/atomRegistry";
import { ThreadWorkspaceDialogHost } from "./chat/ThreadWorkspaceDialog";
import { makeThreadFixture } from "../test-fixtures";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../state/server";

const scopes = vi.hoisted(() => ({
  denied: undefined as string | undefined,
  sourceControl: undefined as unknown,
  hasRemote: false,
  draftId: null as DraftId | null,
  workspaceMoves: true,
  scratchAvailable: false,
  browse: vi.fn().mockResolvedValue({ _tag: "Success", value: { entries: [] } }),
  moveWorkspace: vi.fn().mockResolvedValue({ _tag: "Success" }),
  addProject: vi.fn().mockResolvedValue({ _tag: "Success", value: { projectId: "project-added" } }),
}));
const setup = (deniedScope?: string, sourceControl?: unknown) => {
  scopes.hasRemote = false;
  scopes.draftId = null;
  scopes.workspaceMoves = true;
  scopes.scratchAvailable = false;
  scopes.browse.mockClear();
  scopes.moveWorkspace.mockClear();
  scopes.addProject.mockClear();
  scopes.denied = deniedScope;
  scopes.sourceControl = sourceControl;
};
const remoteThread = scopeThreadRef(
  EnvironmentId.make("remote"),
  ThreadId.make("thread-to-repair"),
);
const workspaceProjects = [
  {
    title: "Current",
    id: ProjectId.make("project-test"),
    environmentId: remoteThread.environmentId,
    workspaceRoot: "/remote/current",
  },
  {
    title: "Destination",
    id: ProjectId.make("target"),
    environmentId: remoteThread.environmentId,
    workspaceRoot: "/remote/target",
  },
  {
    title: "Other machine",
    id: ProjectId.make("target"),
    environmentId: EnvironmentId.make("local"),
    workspaceRoot: "/local/target",
  },
  {
    title: "Archived",
    id: ProjectId.make("archived"),
    environmentId: remoteThread.environmentId,
    workspaceRoot: "/archive",
    archivedAt: "2026-01-01",
  },
];
const githubAvailable = {
  versionControlSystems: [],
  sourceControlProviders: [
    {
      kind: "github",
      label: "GitHub",
      status: "available",
      version: { _tag: "None" },
      installHint: "Install GitHub CLI",
      detail: { _tag: "None" },
      auth: {
        status: "authenticated",
        account: { _tag: "Some", value: "demo" },
        host: { _tag: "None" },
        detail: { _tag: "None" },
      },
    },
  ],
};

vi.mock("@effect/atom-react", async (original) => {
  const actual = await original<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: (...args: Parameters<typeof actual.useAtomValue>) => {
      const [atom] = args;
      if (atom === serverEnvironment.configValueAtom(remoteThread.environmentId))
        return scopes.scratchAvailable;
      if (atom === threadWorkspaceDialogAtom) return actual.useAtomValue(threadWorkspaceDialogAtom);
      if (atom === canMoveThreadWorkspaceAtom(remoteThread.environmentId))
        return scopes.workspaceMoves;
      return atom === primaryServerKeybindingsAtom
        ? DEFAULT_RESOLVED_KEYBINDINGS
        : actual.useAtomValue(...args);
    },
  };
});
vi.mock("../hooks/useTheme", () => ({
  useRenderedAppearance: () => "light",
  useTheme: () => ({ theme: "t3-chat", resolvedTheme: "light", appearanceMode: "light" }),
}));
vi.mock("../hooks/useCustomThemes", () => ({ useCustomThemes: () => [] }));
vi.mock("../hooks/useEnvironmentTheme", () => ({ useEnvironmentThemeDefinitions: () => [] }));
vi.mock("../hooks/useSettings", async (original) => ({
  ...(await original<typeof import("../hooks/useSettings")>()),
  useClientSettings: () => DEFAULT_CLIENT_SETTINGS,
  useUpdateEnvironmentSettings: () => () => undefined,
}));
vi.mock("../hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: () => null,
    scratchWorkspaceRootFor: () => null,
  }),
}));
vi.mock("../hooks/useNewProject", () => ({ useNewProject: () => async () => undefined }));
vi.mock("../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({
    activeDraftThread:
      scopes.draftId === null
        ? null
        : useComposerDraftStore.getState().getDraftSession(scopes.draftId),
    activeThread: null,
    defaultProjectRef: null,
    handleNewThread: async () => undefined,
  }),
  useNewThreadHandler: () => async () => undefined,
}));
vi.mock("../hooks/useOpenPanelPullRequestUrl", () => ({ useOpenPanelPullRequestUrl: () => null }));
vi.mock("../connection/useDesktopLocalBootstraps", () => ({ useDesktopLocalBootstraps: () => [] }));
vi.mock("../state/use-atom-command", () => ({
  // The add-project destination step starts a clone and follows its project id.
  useAtomCommand: (command: unknown) =>
    command === projectEnvironment.moveThreadWorkspace
      ? scopes.moveWorkspace
      : command === projectEnvironment.create
        ? scopes.addProject
        : async () => ({ _tag: "Success", value: { projectId: "project-cloned" } }),
}));
vi.mock("../state/use-atom-query-runner", () => ({
  // Doubles as the add-project folder scan, which finds nothing to track.
  useAtomQueryRunner: (family: unknown) =>
    family === filesystemEnvironment.browse
      ? scopes.browse
      : async () => ({ _tag: "Success", value: { folders: [] } }),
}));
vi.mock("../state/environments", async (original) => ({
  ...(await original<typeof import("../state/environments")>()),
  useEnvironments: () => ({
    environments: [
      {
        environmentId: "local",
        label: "Local",
        connection: { phase: "connected" },
        entry: { target: { _tag: "PrimaryConnectionTarget" } },
        serverConfig: {
          environment: { platform: { os: "linux" }, capabilities: { projectCloneTracking: true } },
          settings: { addProjectBaseDirectory: "/workspace/" },
          newProjectsRoot: "/workspace/",
        },
      },
      ...(scopes.hasRemote
        ? [
            {
              environmentId: "remote",
              label: "Build machine",
              connection: { phase: "connected" },
              entry: { target: { _tag: "BearerConnectionTarget", connectionId: "saved:remote" } },
              serverConfig: {
                environment: {
                  platform: { os: "linux" },
                  capabilities: { threadWorkspaceMoves: scopes.workspaceMoves },
                },
                settings: { addProjectBaseDirectory: "/remote/" },
              },
            },
          ]
        : []),
    ],
  }),
  usePrimaryEnvironmentId: () => "local",
  useEnvironmentProviders: () => new Map(),
}));
vi.mock("../state/entities", async (original) => ({
  ...(await original<typeof import("../state/entities")>()),
  useQuietThreadShell: (ref: ScopedThreadRef | null) =>
    ref ? makeThreadFixture({ environmentId: ref.environmentId, id: ref.threadId }) : null,
  useThreadShell: (ref: ScopedThreadRef) =>
    makeThreadFixture({ id: ref.threadId, environmentId: ref.environmentId }),
  useProjects: () => (scopes.hasRemote || scopes.draftId !== null ? workspaceProjects : []),
  useProject: (ref: ScopedProjectRef | null) =>
    workspaceProjects.find(
      (project) => project.environmentId === ref?.environmentId && project.id === ref.projectId,
    ) ?? null,
  useThreadShells: () => [],
  useVisibleThreadShells: () => [],
  useHiddenThreadKeys: () => new Set(),
  useAnyEnvironmentHiding: () => false,
  useEnvironmentThreadRefs: () => [],
  useServerConfigs: () => new Map(),
  waitForProject: async () => undefined,
}));
vi.mock("../state/queries", async (original) => ({
  ...(await original<typeof import("../state/queries")>()),
  useThreadSearch: (_environmentIds: unknown, query: string) => ({
    matches: [],
    query,
    isPending: false,
  }),
}));
vi.mock("../state/session", async (original) => ({
  ...(await original<typeof import("../state/session")>()),
  useEnvironmentScope: (_environmentId: unknown, scope: string) => scope !== scopes.denied,
  readEnvironmentScope: () => true,
}));
vi.mock("../state/filesystem", async (original) => ({
  ...(await original<typeof import("../state/filesystem")>()),
  useFilesystemReadAccess: () => ({ canReadFiles: true, isPending: false, error: null }),
}));
vi.mock("../state/query", async (original) => ({
  ...(await original<typeof import("../state/query")>()),
  useEnvironmentQuery: (atom: unknown) => {
    const remoteBrowse = (partialPath: string) =>
      filesystemEnvironment.browse({
        environmentId: EnvironmentId.make("remote"),
        input: { partialPath },
      });
    const data =
      scopes.hasRemote && atom === remoteBrowse("/remote/")
        ? { parentPath: "/remote", entries: [{ name: "app", fullPath: "/remote/app" }] }
        : scopes.hasRemote && atom === remoteBrowse("/remote/app/")
          ? { parentPath: "/remote/app", entries: [] }
          : scopes.sourceControl;
    return { data, isLoading: false, isPending: false };
  },
}));
vi.mock("./settings/useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => [],
}));

it("moves only the selected thread to an available project on its own machine", async () => {
  setup();
  scopes.hasRemote = true;
  await using _screen = await render(
    <AppAtomRegistryProvider>
      <style>{appCss}</style>
      <ThreadWorkspaceDialogHost />
    </AppAtomRegistryProvider>,
  );
  await act(() => openThreadWorkspaceDialog(remoteThread, "project"));
  await expect
    .element(page.getByRole("radio", { name: /Other machine|Current|Archived/ }))
    .not.toBeInTheDocument();
  const submit = page.getByRole("button", { name: "Move thread", exact: true });
  await expect.element(submit).toBeDisabled();
  await page.getByText("Destination", { exact: true }).click();
  await expect.element(submit).toBeEnabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.element(submit).not.toBeInTheDocument();
  expect(scopes.moveWorkspace).not.toHaveBeenCalled();
  await act(() => openThreadWorkspaceDialog(remoteThread, "project"));
  await page.getByText("Destination", { exact: true }).click();
  await expect.element(submit).toBeEnabled();
  await submit.click();
  await expect.element(submit).not.toBeInTheDocument();
  expect(scopes.moveWorkspace).toHaveBeenCalledExactlyOnceWith({
    environmentId: remoteThread.environmentId,
    input: { threadId: remoteThread.threadId, target: { type: "project", projectId: "target" } },
  });

  await act(() => openThreadWorkspaceDialog(remoteThread, "scratch"));
  await expect.element(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  scopes.scratchAvailable = true;
  await act(() => openThreadWorkspaceDialog(remoteThread, "scratch"));
  const confirm = page.getByRole("button", { name: "Continue", exact: true });
  await expect.element(confirm).toBeEnabled();
  expect(scopes.moveWorkspace).toHaveBeenCalledTimes(1);
  await confirm.click();
  await expect.element(confirm).not.toBeInTheDocument();
  expect(scopes.moveWorkspace).toHaveBeenLastCalledWith({
    environmentId: remoteThread.environmentId,
    input: { threadId: remoteThread.threadId, target: { type: "scratch" } },
  });
});

it("browses and updates the project on the thread's remote machine", async () => {
  setup();
  scopes.hasRemote = true;
  const thread = remoteThread;
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openThreadWorkspaceDialog(thread, "project-directory"));
  const input = page.getByRole("combobox");
  await expect.element(input).toHaveValue("/remote/");
  await expect.element(page.getByRole("button", { name: /^Use folder/ })).toBeEnabled();
  await page.getByText("app", { exact: true }).click();
  await expect.element(input).toHaveValue("/remote/app/");
  expect(scopes.browse).toHaveBeenCalledWith({
    environmentId: thread.environmentId,
    input: { partialPath: "/remote/app/" },
  });
  await userEvent.keyboard("{Enter}");
  await expect.element(input).not.toBeInTheDocument();
  expect(scopes.moveWorkspace).toHaveBeenCalledExactlyOnceWith({
    environmentId: thread.environmentId,
    input: {
      threadId: thread.threadId,
      target: { type: "project-directory", path: "/remote/app" },
    },
  });
  expect(scopes.addProject).not.toHaveBeenCalled();
});

it.each([
  { scenario: "cancel", expectedEnabled: true, supported: true },
  { scenario: "old server", expectedEnabled: false, supported: false },
  { scenario: "read only", expectedEnabled: false, supported: true },
])(
  "leaves the workspace unchanged on $scenario",
  async ({ scenario, expectedEnabled, supported }) => {
    setup(scenario === "read only" ? AuthOrchestrationOperateScope : undefined);
    scopes.hasRemote = true;
    scopes.workspaceMoves = supported;
    const thread = remoteThread;
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    await act(() => openThreadWorkspaceDialog(thread, "directory"));
    const input = page.getByRole("combobox");
    await expect.element(input).toHaveValue("/remote/");
    const submit = page.getByRole("button", {
      name: /Use folder|This connection cannot change threads/,
    });
    if (expectedEnabled) {
      await expect.element(submit).toBeEnabled();
    } else {
      await expect.element(submit).toBeDisabled();
      await userEvent.keyboard("{Enter}");
      await expect.element(input).toBeInTheDocument();
    }
    await userEvent.keyboard("{Escape}");
    await expect.element(input).not.toBeInTheDocument();
    expect(scopes.moveWorkspace).not.toHaveBeenCalled();
    expect(scopes.addProject).not.toHaveBeenCalled();
  },
);

it("moves an unsent draft to a local folder without moving a server thread", async () => {
  setup();
  const draftId = DraftId.make("workspace-picker-draft");
  scopes.draftId = draftId;
  const environmentId = EnvironmentId.make("local");
  const store = useComposerDraftStore.getState();
  store.setProjectDraftThreadId(
    scopeProjectRef(environmentId, ProjectId.make("draft-source")),
    draftId,
    {
      threadId: ThreadId.make("draft-thread"),
    },
  );
  store.setPrompt(draftId, "Keep this unsent message");
  using cleanup = new DisposableStack();
  cleanup.defer(() => useComposerDraftStore.getState().clearDraftThread(draftId));
  const rootRoute = createRootRoute();
  const draftRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/draft/$draftId",
    component: () => <CommandPalette>{null}</CommandPalette>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([draftRoute]),
    history: createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }),
  });
  // The draft action reads its id from the real route's parameters.
  await using _screen = await render(<RouterProvider router={router} />, { router: false });
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText("Move this draft to a local folder", { exact: true }).click();
  const input = page.getByRole("combobox");
  await input.fill("/local/target");
  await userEvent.keyboard("{Enter}");
  await expect.element(input).not.toBeInTheDocument();
  const moved = useComposerDraftStore.getState();
  expect(moved.getDraftSession(draftId)).toMatchObject({ environmentId, projectId: "target" });
  expect(moved.getComposerDraft(draftId)?.prompt).toBe("Keep this unsent message");
  expect(scopes.moveWorkspace).not.toHaveBeenCalled();
  expect(scopes.addProject).not.toHaveBeenCalled();
});

// The real palette and Base UI input must agree that confirming composition is typing.
describe.each(["repository", "folder", "destination"] as const)("add-project %s", (step) => {
  it.each([
    { isComposing: true, keyCode: 13 },
    { isComposing: false, keyCode: 229 },
  ])("keeps Enter in the input during composition: %j", async (composition) => {
    setup();
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    await act(() => openCommandPalette({ open: "add-project" }));
    await page.getByText(step === "folder" ? "Local folder" : "Git URL", { exact: true }).click();
    const input = () => page.getByRole("combobox");
    if (step === "destination") {
      await input().fill("https://example.com/team/project.git");
      await userEvent.keyboard("{Enter}");
    }
    const value = step === "repository" ? "https://example.com/team/計画.git" : "/workspace/計画";
    await input().fill(value);
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...composition,
    });
    await act(() => input().element().dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
    await expect.element(input()).toHaveValue(value);
    if (step === "repository") {
      await userEvent.keyboard("{Enter}");
      await expect.element(input()).toHaveValue("/workspace/計画");
    } else {
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("combobox")).not.toBeInTheDocument();
    }
  });
});

it.each([
  { step: "folder", source: "Local folder", keys: "", description: /^(?!.*(Ctrl|⌘)).*Add.*Enter/ },
  {
    step: "highlighted folder",
    source: "Local folder",
    keys: "{ArrowDown}",
    description: /Add.*(Ctrl|⌘) Enter/,
  },
  { step: "repository", source: "Git URL", keys: "", description: /Continue.*Enter/ },
  { step: "new project", source: "New project", keys: "", description: /Create.*Enter/ },
  {
    step: "permission-blocked folder",
    source: "Local folder",
    keys: "",
    deniedScope: AuthOrchestrationOperateScope,
    description: "This connection cannot add projects.",
  },
  {
    step: "permission-blocked destination",
    source: "Git URL",
    keys: "https://example.com/team/project.git{Enter}",
    deniedScope: AuthSourceControlWriteScope,
    description: "This connection needs permission to write source control and add projects.",
  },
])(
  "tells screen readers how to submit the $step step",
  async ({ source, keys, deniedScope, description }) => {
    setup(deniedScope);
    await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
    await act(() => openCommandPalette({ open: "add-project" }));
    await page.getByText(source, { exact: true }).click();
    if (keys) await userEvent.keyboard(keys);
    await expect.element(page.getByRole("combobox")).toHaveAccessibleDescription(description);
  },
);

it("keeps the caret in place when an edit briefly makes the folder path not a path", async () => {
  setup();
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText("Local folder", { exact: true }).click();
  const input = () => page.getByRole("combobox");
  await input().fill("/workspace/project");
  await userEvent.keyboard("{Home}{ArrowRight}{Backspace}");
  await expect.element(input()).toHaveValue("workspace/project");
  await userEvent.keyboard("/");
  await expect.element(input()).toHaveValue("/workspace/project");
  await userEvent.keyboard("w");
  await expect.element(input()).toHaveValue("/wworkspace/project");
});

it.each([
  { flow: "Git URL", value: "https://github.com/caopulan/bottega.git", submit: "Continue (Enter)" },
  { flow: "New project", value: "demo-tab-order", submit: /^Create \(/ },
])("moves focus from the $flow input to its enabled submit button on Tab", async (step) => {
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText(step.flow, { exact: true }).click();
  const input = page.getByRole("combobox");
  await input.fill(step.value);
  const submit = page.getByRole("button", { name: step.submit });
  await expect.element(submit).toBeEnabled();
  await userEvent.keyboard("{Tab}");
  await expect.element(submit).toHaveFocus();
});

it("tells screen readers whether a new project will be published", async () => {
  setup(undefined, githubAvailable);
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openCommandPalette({ open: "add-project" }));
  await page.getByText("New project", { exact: true }).click();
  await page.getByRole("combobox").fill("demo-project");
  const option = page.getByRole("option", { name: /Create private repository/ });
  await expect.element(option).toHaveAttribute("aria-checked", "false");
  await option.click();
  await expect.element(option).toHaveAttribute("aria-checked", "true");
});

it("closes the picker when leaving its thread and reports a later save failure in a toast", async () => {
  setup();
  scopes.hasRemote = true;
  const threadB = scopeThreadRef(remoteThread.environmentId, ThreadId.make("other-thread"));
  const folderField = () => page.getByPlaceholder("Choose a workspace folder");
  using toast = vi.spyOn(toastManager, "add");
  const { promise, resolve } = Promise.withResolvers<unknown>();
  scopes.moveWorkspace.mockReturnValueOnce(promise);
  await using _screen = await render(<CommandPalette>{null}</CommandPalette>);
  await act(() => openThreadWorkspaceDialog(remoteThread, "project-directory"));
  await expect.element(folderField()).toHaveValue("/remote/");
  await page.getByText("app", { exact: true }).click();
  await expect.element(folderField()).toHaveValue("/remote/app/");
  await userEvent.keyboard("{Enter}");
  expect(scopes.moveWorkspace).toHaveBeenCalledOnce();

  await act(() => retainThreadOverlaysForThread(scopedThreadKey(threadB)));
  await expect.element(folderField()).not.toBeInTheDocument();
  await act(() => resolve({ _tag: "Failure", cause: Cause.fail(new Error("Folder is missing")) }));

  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", description: "Folder is missing" }),
  );
});
