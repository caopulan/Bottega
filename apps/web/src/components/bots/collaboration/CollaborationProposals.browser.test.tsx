import { EnvironmentId, ThreadId, type CollaborationProposal } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  allowed: true,
  online: true,
  workerTitle: "Fix auth token refresh",
  calls: [] as unknown[],
}));

function setup(overrides?: Partial<typeof state>) {
  state.allowed = overrides?.allowed ?? true;
  state.online = overrides?.online ?? true;
  state.workerTitle = overrides?.workerTitle ?? "Fix auth token refresh";
  state.calls = [];
}

vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useQuietThreadShell: () => ({ title: state.workerTitle }) as never,
}));

vi.mock(import("~/state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironment: () =>
    ({
      connection: { phase: state.online ? "connected" : "backoff" },
    }) as never,
}));

vi.mock(import("~/state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => async (payload: unknown) => {
    state.calls.push(payload);
    return {
      _tag: "Success" as const,
      value: {
        proposal: {
          id: "prop-1",
          roomId: "room-1",
          workerThreadId: ThreadId.make("worker-thread-12345678"),
          memberId: "m-1",
          memberName: "Security Bot",
          instruction: "Add regression test for expired refresh tokens",
          state: "approved" as const,
          createdAt: 1_700_000_000_000,
          resolvedAt: 1_700_000_001_000,
          runId: "run-1",
          detail: null,
        },
      },
    };
  }) as never,
}));

vi.mock(import("~/state/server"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      collaborationDecide: Object.assign(actual.serverEnvironment.collaborationDecide, {
        permissionAtom: () => Atom.make(() => state.allowed),
      }),
    },
  };
});

import { render } from "../../../../test/render";
import { CollaborationPendingProposals } from "./CollaborationProposals";

const env = EnvironmentId.make("env-1");
const workerId = ThreadId.make("worker-thread-12345678");

const pendingProposal: CollaborationProposal = {
  id: "prop-1",
  roomId: "room-1",
  workerThreadId: workerId,
  memberId: "m-1",
  memberName: "Security Bot",
  instruction: "Add regression test for expired refresh tokens",
  state: "pending",
  createdAt: 1_700_000_000_000,
  resolvedAt: null,
  runId: null,
  detail: null,
};

it("requires explicit human confirmation with target worker and exact instruction, and respects permission gates", async () => {
  setup();
  await using screen = await render(
    <CollaborationPendingProposals env={env} proposals={[pendingProposal]} />,
  );

  await expect.element(screen.getByText("Security Bot")).toBeVisible();
  await expect.element(screen.getByText("Fix auth token refresh")).toBeVisible();
  await expect.element(screen.getByText("#worker-t")).toBeVisible();
  await expect
    .element(screen.getByText("Add regression test for expired refresh tokens"))
    .toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Confirm & run turn" }));
  expect(state.calls).toHaveLength(1);
  expect(state.calls[0]).toMatchObject({
    environmentId: env,
    input: {
      roomId: "room-1",
      proposalId: "prop-1",
      workerThreadId: workerId,
      instruction: "Add regression test for expired refresh tokens",
      decision: "approve",
    },
  });

  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(state.calls).toHaveLength(2);
  expect(state.calls[1]).toMatchObject({
    environmentId: env,
    input: {
      roomId: "room-1",
      proposalId: "prop-1",
      workerThreadId: workerId,
      instruction: "Add regression test for expired refresh tokens",
      decision: "reject",
    },
  });

  setup({ allowed: false });
  await screen.rerender(
    <CollaborationPendingProposals key="readonly" env={env} proposals={[pendingProposal]} />,
  );
  await expect.element(screen.getByRole("button", { name: "Confirm & run turn" })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
});
