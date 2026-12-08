import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawTranscript } from "./OpenClawTranscript";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type CollaborationMessage,
} from "@renaissancemind/contracts";
import { collaborationTranscriptMessages } from "@renaissancemind/client-runtime/openClawTranscript";
import { RegistryContext } from "@effect/atom-react";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { environmentProjects } from "~/state/projects";
import { environmentThreadShells } from "~/state/threads";
import { orchestrationEnvironment } from "~/state/orchestration";
import { serverEnvironment } from "~/state/server";

it("renders a Room's messages, source events and mention actions using the direct conversation timeline", async () => {
  const environmentId = EnvironmentId.make("timeline-test");
  const threadId = ThreadId.make("source-thread");
  const base = { roomId: "room", ordinal: 1, at: 0, mentions: [] };
  const messages: CollaborationMessage[] = [
    {
      ...base,
      id: "user",
      kind: "chat",
      text: "Review the release",
      author: { kind: "user", name: "You" },
    },
    {
      ...base,
      id: "worker",
      kind: "chat",
      text: "Build complete\n\nThree tests passed",
      author: { kind: "worker", name: "Release QA", threadId },
    },
    {
      ...base,
      id: "reply",
      kind: "chat",
      text: "I checked the build.",
      author: {
        kind: "bot",
        memberId: "member",
        name: "Reviewer",
        agent: { environmentId, bindingId: "gateway", agentId: "reviewer" },
      },
    },
    {
      ...base,
      id: "result",
      kind: "worker-result",
      text: "Worker finished",
      author: { kind: "worker", name: "Release QA", threadId },
    },
  ];
  const mentioned: string[] = [];
  let inspections = 0;
  await using screen = await render(
    <OpenClawTranscript
      messages={collaborationTranscriptMessages(messages, environmentId)}
      onMention={(id) => mentioned.push(id)}
      onInspect={() => {
        inspections += 1;
      }}
    />,
  );
  expect(screen.container.querySelector("[data-user-message-bubble]")?.textContent).toContain(
    "Review the release",
  );
  const event = screen.getByRole("button", { name: /Build complete/ });
  await expect.element(event).toHaveAttribute("aria-expanded", "false");
  expect(
    screen
      .getByRole("link", { name: "Open source session: Release QA" })
      .elements()
      .map((element) => element.getAttribute("href")),
  ).toEqual(["/timeline-test/source-thread", "/timeline-test/source-thread"]);
  await userEvent.click(event);
  expect(inspections).toBe(1);
  await expect.element(screen.getByText("Three tests passed")).toBeVisible();
  await expect.element(screen.getByText("I checked the build.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Mention Reviewer" }));
  expect(mentioned).toEqual(["member"]);
  await expect
    .element(screen.getByRole("button", { name: /Worker result.*Worker finished/ }))
    .toBeVisible();
});

it("shows the actual source project and current agent session before opening a T3 notification", async () => {
  const environmentId = EnvironmentId.make("source-environment");
  const threadId = ThreadId.make("source-session");
  const projectId = ProjectId.make("source-project");
  const ref = { environmentId, threadId };
  const time = "2026-12-08T00:00:00.000Z";
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(environmentThreadShells.quietThreadShellAtom(ref), null, {
        skipInitialRun: true,
      }),
      Atom.initialValue(
        orchestrationEnvironment.threadLinkMetadata({
          environmentId,
          input: { threadIds: [threadId] },
        }),
        AsyncResult.success({
          [threadId]: {
            title: "Release verification",
            projectId,
            providerInstanceId: ProviderInstanceId.make("codex"),
          },
        }),
        { skipInitialRun: true },
      ),
      Atom.initialValue(
        environmentProjects.projectAtom({ environmentId, projectId }),
        {
          id: projectId,
          environmentId,
          title: "ShowAI",
          workspaceRoot: "/workspace/showai",
          defaultModelSelection: null,
          projectIcon: { kind: "emoji", emoji: "📘" },
          createdAt: time,
          updatedAt: time,
          scripts: [],
        },
        { skipInitialRun: true },
      ),
      Atom.initialValue(serverEnvironment.providersValueAtom(environmentId), null, {
        skipInitialRun: true,
      }),
    ],
  });
  try {
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <OpenClawTranscript
          environmentId={environmentId}
          messages={[
            {
              id: "notification",
              role: "system",
              source: "webhook",
              at: 0,
              text: "Release is ready\n\nThe tests passed.",
              origin: {
                kind: "t3-notification",
                status: "completed",
                sender: "Previous session title",
                thread: { ...ref, title: "Previous session title" },
              },
            },
          ]}
        />
      </RegistryContext.Provider>,
    );
    const source = screen.getByRole("link", { name: "Open source session: Release verification" });
    await expect.element(source).toHaveAttribute("href", "/source-environment/source-session");
    await expect.element(screen.getByText("ShowAI")).toBeVisible();
    expect(source.element().textContent).toContain("📘");
    expect(source.element().querySelector("svg")).not.toBeNull();
    expect(screen.getByText("Webhook", { exact: true }).query()).toBeNull();
    const disclosure = screen.getByRole("button", { name: /Release is ready/ });
    await expect.element(disclosure).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(disclosure);
    await expect.element(screen.getByText("The tests passed.")).toBeVisible();
    await userEvent.click(source);
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe("/source-environment/source-session"),
    );
  } finally {
    registry.dispose();
  }
});

it("distinguishes two notices from one sender and expands them independently", async () => {
  const origin = {
    role: "system",
    source: "webhook",
    senderLabel: "Build service",
    at: 0,
  } as const;
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          ...origin,
          id: "archive",
          text: "Release archived\n\nThe archive contains twelve files.",
        },
        { ...origin, id: "review", text: "Review requested\n\nTwo files need a review." },
      ]}
    />,
  );
  const archive = screen.getByRole("button", { name: /Release archived/ });
  const review = screen.getByRole("button", { name: /Review requested/ });
  await expect.element(archive).toHaveAttribute("aria-expanded", "false");
  await expect.element(review).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(archive);
  await expect.element(screen.getByText("The archive contains twelve files.")).toBeVisible();
  await expect.element(review).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(review);
  await userEvent.click(archive);
  await expect.element(review).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Two files need a review.")).toBeVisible();
});

it("opens a webhook in the timeline and keeps the assistant response separate", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          id: "hook",
          role: "system",
          source: "webhook",
          text: "Import finished\n\n**Report available**\n[View report](https://example.org/report)",
          at: 0,
        },
        { id: "reply", role: "assistant", text: "I checked the report.", at: 0 },
      ]}
    />,
  );
  const notice = screen.getByRole("button", { name: "Webhook · Import finished" });
  await expect.element(notice).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("I checked the report.")).toBeVisible();
  expect(screen.container.querySelector("[data-user-message-bubble]")).toBeNull();
  await userEvent.click(notice);
  expect(screen.getByText("Import finished", { exact: true }).elements()).toHaveLength(1);
  await expect.element(screen.getByText("Report available")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "View report" })).toBeVisible();
  expect(screen.container.querySelector("strong + br")).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  await expect.element(notice).toHaveAttribute("aria-expanded", "false");
});

it("opens an attachment-only notice and leaves an empty notice static", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        {
          id: "files",
          role: "system",
          source: "webhook",
          text: "",
          at: 0,
          presentation: {
            kind: "content",
            parts: [
              { type: "file", name: "weekly.csv" },
              { type: "image", name: "chart.png" },
            ],
          },
        },
        {
          id: "empty",
          role: "system",
          source: "webhook",
          senderLabel: "Empty feed",
          text: "",
          at: 0,
        },
      ]}
    />,
  );
  const files = screen.getByRole("button", { name: /weekly\.csv.*2 attachments/ });
  await expect.element(files).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: /Empty feed/ }).elements()).toHaveLength(0);
  await userEvent.click(files);
  await expect.element(screen.getByText("chart.png")).toBeVisible();
  expect(screen.getByText("weekly.csv", { exact: true }).elements()).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Copy message" }).elements()).toHaveLength(0);
});

it("renders legacy messages, tools and streaming Markdown through the conversation components", async () => {
  await using screen = await render(
    <OpenClawTranscript
      messages={[
        { id: "old", role: "user", text: "Compare **both** versions.", at: 0 },
        {
          id: "call",
          role: "tool",
          text: "Only in the result",
          at: 0,
          presentation: { kind: "tool", title: "Read report", status: "failed" },
        },
        { id: "reset", role: "system", text: "Reset", at: 0, presentation: { kind: "reset" } },
      ]}
      liveReplies={[{ runId: "live", text: "The **new** version." }]}
    />,
  );
  expect(screen.container.querySelector("[data-user-message-bubble] strong")?.textContent).toBe(
    "both",
  );
  await expect.element(screen.getByText("Session reset")).toBeVisible();
  await expect.element(screen.getByText("new", { exact: true })).toBeVisible();
  const tool = screen.getByRole("button", { name: /Read report.*Failed/ });
  await expect.element(tool).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Only in the result")).toBeVisible();
  await userEvent.click(tool);
  await expect.element(tool).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}");
  await expect.element(tool).toHaveAttribute("aria-expanded", "true");
});

it("keeps the Room Bot's author and visible text while replacing a partial with its final reply", async () => {
  const environmentId = EnvironmentId.make("timeline-test");
  const author = {
    kind: "bot" as const,
    memberId: "reviewer",
    name: "Reviewer",
    agent: { environmentId, bindingId: "gateway", agentId: "reviewer" },
  };
  const live = { id: "message", author, text: "First words" };
  await using screen = await render(
    <OpenClawTranscript messages={collaborationTranscriptMessages([], environmentId, [live])} />,
  );
  await expect.element(screen.getByText("First words")).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Reviewer" })).toBeInTheDocument();
  await screen.rerender(
    <OpenClawTranscript
      messages={collaborationTranscriptMessages(
        [
          {
            roomId: "room",
            at: 123,
            ordinal: 1,
            id: "message",
            author,
            kind: "chat",
            mentions: [],
            text: "Finished answer",
          },
        ],
        environmentId,
        [live],
      )}
    />,
  );
  await expect.element(screen.getByText("Finished answer")).toBeVisible();
  expect(screen.getByText("First words").query()).toBeNull();
});

it("shows the running assistant before its first text and quotes a persisted Gateway entry", async () => {
  const replies: string[] = [];
  await using screen = await render(
    <OpenClawTranscript
      botLabel="Researcher"
      activeRunIds={["run"]}
      messages={[
        {
          id: "ui:user:0",
          sourceMessageId: "gateway-user",
          role: "user",
          text: "Review my change",
          at: 0,
        },
        {
          id: "ui:bot:0",
          sourceMessageId: "gateway-bot",
          replyToId: "gateway-user",
          role: "assistant",
          text: "I will review it.",
          at: 0,
        },
      ]}
      onReply={(row) => {
        if (row.sourceMessageId) replies.push(row.sourceMessageId);
      }}
    />,
  );
  await expect.element(screen.getByRole("status")).toBeVisible();
  expect(screen.getByRole("status").element().textContent).toContain("Working");
  await userEvent.click(screen.getByRole("button", { name: "Reply to Researcher" }));
  expect(replies).toEqual(["gateway-bot"]);
  await userEvent.click(screen.getByRole("button", { name: "Review my change" }));
  expect(screen.container.querySelector('[data-bot-source="gateway-user"]')).not.toBeNull();
});

it("displays image attachments inline and opens their gallery", async () => {
  const image = new URL("../../mcp/logos/openclaw.png?no-inline", import.meta.url).href;
  await using screen = await render(
    <OpenClawTranscript
      botLabel="Researcher"
      messages={[
        {
          id: "response",
          role: "assistant",
          at: 0,
          text: "",
          presentation: {
            kind: "content",
            parts: [
              {
                type: "image",
                name: "First diagram",
                mimeType: "image/png",
                reference: { kind: "external", url: image },
              },
              {
                type: "image",
                name: "Second diagram",
                mimeType: "image/png",
                reference: { kind: "external", url: image },
              },
            ],
          },
        },
      ]}
    />,
  );
  await expect.element(screen.getByRole("img", { name: "First diagram" })).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "Second diagram" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Open Second diagram" }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
});
