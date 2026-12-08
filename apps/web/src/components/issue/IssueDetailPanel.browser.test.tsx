import { RegistryContext } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  IssueTrackerKind,
  ProjectId,
  type AuthSessionState,
  type IssueDetail,
} from "@renaissancemind/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { issueEnvironment } from "~/state/issues";
import { environmentSession } from "~/state/session";
import { RightPanelSheet } from "../RightPanelSheet";
import { IssueDetailPanel } from "./IssueDetailPanel";

const environmentId = EnvironmentId.make("issue-panel-test");
const detail: IssueDetail = {
  tracker: IssueTrackerKind.make("github"),
  host: "github.com",
  scope: "owner/repo",
  key: "7",
  displayKey: "#7",
  title: "Something is broken",
  url: "https://github.com/owner/repo/issues/7",
  author: null,
  state: { category: "open", name: "Open" },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  closedAt: null,
  assignees: [],
  labels: [],
  commentCount: 0,
  projectId: ProjectId.make("project-1"),
  projectTitle: "Project",
  writable: true,
  capabilities: {
    create: false,
    edit: true,
    comment: false,
    labels: true,
    assignees: true,
    reactions: false,
    templates: false,
    linkedPullRequests: false,
    events: false,
    search: false,
  },
  viewerPermissions: {
    setState: false,
    comment: false,
    edit: true,
    labels: true,
    assignees: true,
  },
  states: [],
  viewer: null,
  body: "",
  comments: [],
  commentsCursor: null,
  events: [],
  linkedPullRequests: [],
};

const session: AuthSessionState = {
  authenticated: true,
  scopes: [AuthOrchestrationOperateScope],
  auth: {
    policy: "loopback-browser",
    bootstrapMethods: [],
    sessionMethods: [],
    sessionCookieName: "session",
  },
};
const reference = {
  projectId: detail.projectId,
  tracker: detail.tracker,
  scope: detail.scope,
  key: detail.key,
};

function setup(comments: IssueDetail["comments"] = []) {
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(
        issueEnvironment.detail({ environmentId, input: reference }),
        AsyncResult.success({ ...detail, commentCount: comments.length, comments }),
        { skipInitialRun: true },
      ),
      Atom.initialValue(issueEnvironment.comment.permissionAtom(environmentId), true),
      Atom.initialValue(
        environmentSession.sessionStateAtom(environmentId),
        AsyncResult.success(session),
        { skipInitialRun: true },
      ),
    ],
  });
  return {
    panel: () => (
      <RegistryContext.Provider value={registry}>
        <IssueDetailPanel environmentId={environmentId} reference={reference} />
      </RegistryContext.Provider>
    ),
    [Symbol.dispose]: () => registry.dispose(),
  };
}

it("keeps expanded issue comments across panel tabs", async () => {
  using context = setup([
    {
      id: "log",
      author: null,
      body: Array.from({ length: 40 }, (_, i) => "Log line " + i).join("\n\n"),
      createdAt: detail.createdAt,
      url: null,
    },
  ]);
  await using screen = await render(context.panel());
  await screen.getByRole("button", { name: "Show full comment" }).click();
  await screen.rerender(<div>Another tab</div>);
  await screen.rerender(context.panel());
  await expect
    .element(screen.getByRole("button", { name: "Show less" }))
    .toHaveAttribute("aria-expanded", "true");
});

it("returns keyboard focus when cancelling edits in the issue sheet", async () => {
  using context = setup();
  const close = vi.fn();
  await using _screen = await render(
    <RightPanelSheet animationDurationMs={0} open onClose={close}>
      {context.panel()}
    </RightPanelSheet>,
  );
  const title = page.getByRole("button", { name: "Edit title" });
  await act(() => title.element().focus());
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: "Issue title" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(title).toHaveFocus();
  expect(close).not.toHaveBeenCalled();
  const description = page.getByRole("button", { name: "Edit description" });
  await act(() => description.element().focus());
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox", { name: "Description" })).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(description).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it("returns focus to Link to thread when Escape closes the issue thread picker", async () => {
  using context = setup();
  await using screen = await render(context.panel());
  const trigger = screen.getByRole("button", { name: "Link to thread" });
  await act(() => trigger.element().focus());
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByPlaceholder("Search threads or projects...")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
});
