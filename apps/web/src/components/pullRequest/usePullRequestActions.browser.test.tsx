import { SourceControlProviderKind } from "@renaissancemind/contracts";
import { Cause } from "effect";
import { page } from "vite-plus/test/browser";
import { type EnvironmentPullRequestEntry } from "./pullRequestList.logic";
import { usePullRequestCloseBatch } from "./usePullRequestActions";
import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type PullRequestRef,
} from "@renaissancemind/contracts";
import { sourceControlClients } from "@renaissancemind/client-runtime/source-control-clients";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { useComposerDraftStore } from "~/composerDraftStore";
import { ToastProvider } from "../ui/toast";
import { usePullRequestActionRunner, usePullRequestHandoffs } from "./usePullRequestActions";

const state = vi.hoisted(() => ({
  runAction: vi.fn(),
  newThread: vi.fn(),
  prepareThread: vi.fn(),
}));
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => state.runAction) as never,
}));
vi.mock(import("~/hooks/useHandleNewThread"), () => ({
  useNewThreadHandler: (() => state.newThread) as never,
}));
vi.mock(import("~/state/sourceControlActions"), () => ({
  usePreparePullRequestThreadAction: (() => ({ run: state.prepareThread })) as never,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function MergeButton({ reference }: { reference: PullRequestRef }) {
  const { actionPending, pendingAction, perform } = usePullRequestActionRunner({
    environmentId: EnvironmentId.make("environment"),
    reference,
    headSha: `head-${reference.number}`,
    terminology: sourceControlClients.get(undefined).changeRequest,
  });
  return (
    <button type="button" disabled={actionPending} onClick={() => void perform("merge")}>
      {pendingAction === "merge" ? "Merging..." : "Merge"}
    </button>
  );
}

function setup() {
  state.runAction.mockReset();
  state.newThread.mockReset();
  state.prepareThread.mockReset();
}

it("keeps pending merges with their pull request when navigating between threads", async () => {
  setup();
  const first: PullRequestRef = {
    projectId: ProjectId.make("project"),
    repository: "owner/repo",
    number: 1,
  };
  const second = { ...first, number: 2 };
  const firstResult = deferred<{ _tag: "Success"; value: void }>();
  const secondResult = deferred<{ _tag: "Success"; value: void }>();
  state.runAction
    .mockReturnValueOnce(firstResult.promise)
    .mockReturnValueOnce(secondResult.promise);
  await using screen = await render(<MergeButton reference={first} />);
  const button = screen.getByRole("button");

  await userEvent.click(button);
  await expect.element(button).toHaveTextContent("Merging...");
  await screen.rerender(
    <MergeButton reference={{ ...first, projectId: ProjectId.make("other-project") }} />,
  );
  await expect.element(button).toHaveTextContent("Merge");
  await expect.element(button).toBeEnabled();
  await screen.rerender(<MergeButton reference={first} />);
  await expect.element(button).toHaveTextContent("Merging...");
  await expect.element(button).toBeDisabled();
  await screen.rerender(<MergeButton reference={second} />);
  await expect.element(button).toHaveTextContent("Merge");
  await expect.element(button).toBeEnabled();
  await userEvent.click(button);
  expect(state.runAction).toHaveBeenCalledTimes(2);
  // Each merge is pinned to the head its own row showed.
  expect(state.runAction.mock.calls.map(([call]) => call.input.expectedHeadSha)).toEqual([
    "head-1",
    "head-2",
  ]);

  await screen.rerender(<MergeButton reference={first} />);
  await expect.element(button).toHaveTextContent("Merging...");
  await expect.element(button).toBeDisabled();
  await act(async () => {
    firstResult.resolve({ _tag: "Success", value: undefined });
    await firstResult.promise;
  });
  await expect.element(button).toHaveTextContent("Merge");
  await screen.rerender(<MergeButton reference={second} />);
  await expect.element(button).toHaveTextContent("Merging...");
  await act(async () => {
    secondResult.resolve({ _tag: "Success", value: undefined });
    await secondResult.promise;
  });
  await expect.element(button).toHaveTextContent("Merge");
});

function FixChecksButton() {
  const { startHandoff } = usePullRequestHandoffs({
    environmentId: EnvironmentId.make("environment"),
    detail: {
      projectId: ProjectId.make("project"),
      workspaceRoot: "/repo",
      url: "https://github.com/owner/repo/pull/1",
    },
  });
  return (
    <button type="button" onClick={() => void startHandoff("fix", { prompt: "Fix the checks" })}>
      Fix
    </button>
  );
}

it("stops a pull request handoff when its loading toast is dismissed", async () => {
  setup();
  const prepared = deferred<{
    _tag: "Success";
    value: {
      branch: string;
      worktreePath: string;
      isOnPullRequestHead: boolean;
      pullRequest: { url: string };
    };
  }>();
  state.newThread
    .mockResolvedValueOnce({ draftId: "draft-1", threadId: ThreadId.make("thread-1") })
    .mockResolvedValueOnce({ draftId: "draft-2", threadId: ThreadId.make("thread-1") });
  state.prepareThread.mockReturnValueOnce(prepared.promise);
  await using screen = await render(
    <ToastProvider>
      <FixChecksButton />
    </ToastProvider>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Fix" }));
  const toast = screen.getByRole("dialog", { name: "Preparing the pull request checkout..." });
  await expect.element(toast).toBeVisible();
  await userEvent.click(toast.getByRole("button", { name: "Dismiss notification" }));
  await expect.element(toast).not.toBeInTheDocument();
  await act(async () => {
    prepared.resolve({
      _tag: "Success",
      value: {
        branch: "pr-1",
        worktreePath: "/repo-worktrees/pr-1",
        isOnPullRequestHead: true,
        pullRequest: { url: "https://github.com/owner/repo/pull/1" },
      },
    });
    await prepared.promise;
  });

  expect(state.newThread).toHaveBeenCalledTimes(1);
  expect(useComposerDraftStore.getState().getComposerDraft("draft-2" as never)?.prompt ?? "").toBe(
    "",
  );
});

function batchPullRequestEntry(number: number): EnvironmentPullRequestEntry {
  return {
    environmentId: EnvironmentId.make("environment"),
    provider: SourceControlProviderKind.make("github"),
    host: "github.com",
    projectId: ProjectId.make("project"),
    projectTitle: "repo",
    repository: "owner/repo",
    number,
    title: `Pull request ${number}`,
    url: `https://github.com/owner/repo/pull/${number}`,
    author: { login: "octocat", name: null, avatarUrl: null },
    headBranch: `pr-${number}`,
    baseBranch: "main",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 1,
    deletions: 0,
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-02T00:00:00Z",
    viewerReviewRequested: false,
    labels: [],
  };
}

function BatchCloseButton({ entries }: { entries: readonly EnvironmentPullRequestEntry[] }) {
  const { close } = usePullRequestCloseBatch(() => {});
  return (
    <button type="button" onClick={() => void close(entries)}>
      Close batch
    </button>
  );
}

it("uses singular wording when a single-entry batch close fails and plural for multi-entry batches", async () => {
  setup();
  state.runAction
    .mockResolvedValueOnce({
      _tag: "Failure",
      cause: Cause.fail(new Error("Permission denied")),
    })
    .mockResolvedValueOnce({ _tag: "Success", value: undefined })
    .mockResolvedValueOnce({
      _tag: "Failure",
      cause: Cause.fail(new Error("Permission denied")),
    });

  await using screen = await render(
    <ToastProvider>
      <BatchCloseButton entries={[batchPullRequestEntry(1)]} />
    </ToastProvider>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Close batch" }));
  const firstToast = page.getByRole("dialog");
  await expect
    .element(page.getByRole("dialog", { name: "Closed 0 of 1 pull request", exact: true }))
    .toBeVisible();
  await userEvent.click(firstToast.getByRole("button", { name: "Dismiss notification" }));
  await expect.element(firstToast).not.toBeInTheDocument();

  await screen.rerender(
    <ToastProvider>
      <BatchCloseButton entries={[batchPullRequestEntry(2), batchPullRequestEntry(3)]} />
    </ToastProvider>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Close batch" }));
  await expect
    .element(page.getByRole("dialog", { name: "Closed 1 of 2 pull requests", exact: true }))
    .toBeVisible();
});
