import "~/index.css";
import {
  EnvironmentId,
  ProviderDriverKind,
  ThreadId,
  TurnItemId,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
vi.mock(import("./CommandOutputPanel"), () => ({
  useCommandOutputStreaming: () => true,
  CommandOutputPanel: () => <div>Command output stream</div>,
}));

import { ShellCommandBlock } from "./ShellCommandBlock";
import { render } from "../../../test/render";
import { backgroundWorkNowItem } from "./ThreadActivityBanners";
import { ThreadNow } from "./ThreadNow";

it("opens full command details for short labels and keeps pending tasks current", async () => {
  const command = "python3 audit.py -j 6\n> scratch/audit.log 2>&1";
  const commandItem = (status: "running" | "completed") => ({
    id: TurnItemId.make("bash-1"),
    threadId: ThreadId.make("thread"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status,
    title: null,
    startedAt: null,
    completedAt: null,
    updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
    type: "command_execution" as const,
    input: command,
    output: "Command running in background with ID: native-task",
  });
  const view = (
    description?: string,
    status: "running" | "completed" = "completed",
    explicitItem = true,
  ) => (
    <ThreadNow
      attention={null}
      goal={null}
      work={backgroundWorkNowItem({
        environmentId: EnvironmentId.make("test"),
        threadId: ThreadId.make("thread"),
        tasks: [
          {
            taskId: "native-task",
            itemId: explicitItem ? TurnItemId.make("bash-1") : undefined,
            kind: "command",
            description,
            command,
            awaited: true,
          },
        ],
        turnItems: [
          commandItem(status),
          {
            ...commandItem("running"),
            id: TurnItemId.make("native-match"),
            nativeItemRef: {
              driver: ProviderDriverKind.make("codex"),
              nativeId: "native-task",
              strength: "strong",
            },
            ordinal: 2,
          },
        ],
        stopDisabled: false,
        stopping: false,
        onStop: async () => undefined,
        onOpenThread: () => undefined,
      })}
    />
  );
  await using screen = await render(view("Audit"));
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  const details = page.getByRole("region", { name: "Background work" });
  await vi.waitFor(() => expect(details.element().textContent).toContain(command));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  const hide = page.getByRole("button", { name: "Hide", exact: true });
  await expect.element(hide).toHaveAttribute("aria-expanded", "true");
  expect(hide.element().getAttribute("aria-controls")).toBe(details.element().id);
  await expect.element(page.getByText("Command output stream")).not.toBeInTheDocument();

  await screen.rerender(view(command));
  await expect.element(page.getByRole("heading", { name: "Command", exact: true })).toBeVisible();
  await screen.rerender(view());
  await expect.element(page.getByRole("heading", { name: "Command", exact: true })).toBeVisible();

  await screen.rerender(view("Check remaining modules", "running"));
  await expect
    .element(page.getByRole("heading", { name: "Check remaining modules" }))
    .toBeVisible();
  await expect.element(page.getByText("Command output stream")).toBeVisible();
  await screen.rerender(view("Native fallback", "completed", false));
  await expect.element(page.getByText("Command output stream")).toBeVisible();
  await hide.click();
  await expect.element(details).not.toBeInTheDocument();
  await expect.element(page.getByText("Command output stream")).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Details", exact: true }))
    .toHaveAttribute("aria-expanded", "false");
});

it("gives a subagent the same status as the background work line", async () => {
  await using screen = await render(
    <ThreadNow
      attention={null}
      goal={null}
      work={backgroundWorkNowItem({
        environmentId: EnvironmentId.make("test"),
        threadId: ThreadId.make("thread"),
        tasks: [
          {
            taskId: "subagent-task",
            kind: "subagent",
            description: "Review refactor diffs",
            childThreadId: ThreadId.make("child"),
          },
        ],
        turnItems: [],
        stopDisabled: false,
        stopping: false,
        onStop: async () => undefined,
        onOpenThread: () => undefined,
      })}
    />,
  );
  await expect.element(page.getByText("Running · Review refactor diffs")).toBeVisible();
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  await expect
    .element(
      page.getByRole("region", { name: "Background work" }).getByText("Running", { exact: true }),
    )
    .toBeVisible();
});

it("expands a long command independently from its literal output", async () => {
  const command = Array.from({ length: 9 }, (_, index) => "echo line-" + index).join("\n");
  await using screen = await render(
    <ShellCommandBlock command={command}>{"output line"}</ShellCommandBlock>,
  );
  const output = screen.getByRole("region", { name: "Output" });
  await expect.element(output).toHaveTextContent("output line");
  const more = screen.getByRole("button", { name: "Show more" });
  await expect.element(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect
    .element(screen.getByRole("button", { name: "Show less" }))
    .toHaveAttribute("aria-expanded", "true");
  await screen.getByRole("button", { name: "Show less" }).click();
  await expect.element(more).toHaveAttribute("aria-expanded", "false");
  await screen.rerender(<ShellCommandBlock command="echo short">{"new line"}</ShellCommandBlock>);
  await expect.element(more).not.toBeInTheDocument();
  await expect.element(output).toHaveTextContent("new line");
});
