import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawTranscript } from "./OpenClawTranscript";
import { useBotTranscriptScroll } from "./useBotTranscriptScroll";
import { useRef, useState } from "react";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type CollaborationMessage,
} from "@renaissancemind/contracts";
import { collaborationTranscriptMessages } from "@renaissancemind/client-runtime/openClawTranscript";
import { RegistryContext } from "@effect/atom-react";
import { Effect, Stream } from "effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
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
  await expect.element(tool).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Only in the result").query()).toBeNull();
  await userEvent.click(tool);
  await expect.element(tool).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Only in the result")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.element(tool).toHaveAttribute("aria-expanded", "false");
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

it("renders the Bot author header above its run activity and folds completed and live steps into one turn card", async () => {
  await using screen = await render(
    <OpenClawTranscript
      botLabel="OpenClaw"
      activeRunIds={["run-mail"]}
      messages={[
        {
          id: "u1",
          role: "user",
          at: 1000,
          text: "Check my flight and hotel bookings",
        },
        {
          id: "r1",
          role: "assistant",
          runId: "run-mail",
          at: 2000,
          text: "Scanning connected mailboxes",
          presentation: { kind: "reasoning" },
        },
        {
          id: "t1",
          role: "tool",
          runId: "run-mail",
          at: 4000,
          text: "5 accounts",
          presentation: {
            kind: "tool",
            title: "Mailbridge Mail List Accounts",
            status: "completed",
          },
        },
      ]}
      liveReplies={[
        {
          runId: "run-mail",
          text: "",
          startedAt: 1500,
          activity: [{ kind: "tool", id: "tool-live", name: "mailbridge__mail_list_messages" }],
        },
      ]}
    />,
  );
  const authorHeading = [...screen.container.querySelectorAll("span.font-semibold")].find(
    (el) => el.textContent === "OpenClaw",
  )!;
  expect(authorHeading).toBeDefined();
  const activityButton = screen.getByRole("button", { name: /Run activity/i }).element();
  expect(
    authorHeading.compareDocumentPosition(activityButton) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  await expect
    .element(screen.getByRole("button", { name: /Run activity/i }))
    .toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText(/mailbridge__mail_list_messages/)).toBeVisible();
  expect(screen.getByText("Mailbridge Mail List Accounts").query()).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /Run activity/i }));
  await expect
    .element(screen.getByRole("button", { name: /Run activity/i }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Mailbridge Mail List Accounts")).toBeVisible();
  await expect.element(screen.getByText(/mailbridge__mail_list_messages/)).toBeVisible();
});

it("keeps failed tool groups collapsed by default with a failure count and leaves row details collapsed in expanded mode", async () => {
  const messages = [
    {
      id: "t1",
      role: "tool" as const,
      runId: "run-fail",
      at: 1000,
      text: "exit status 1: missing file",
      presentation: { kind: "tool" as const, title: "Inspect config", status: "failed" as const },
    },
    {
      id: "t2",
      role: "tool" as const,
      runId: "run-fail",
      at: 2000,
      text: "fallback loaded",
      presentation: { kind: "tool" as const, title: "Read fallback", status: "completed" as const },
    },
    {
      id: "a1",
      role: "assistant" as const,
      runId: "run-fail",
      at: 3000,
      text: "Used fallback config.",
    },
  ];
  await using screen = await render(<OpenClawTranscript messages={messages} />);
  const groupButton = screen.getByRole("button", { name: /Run activity.*1 failed/i });
  await expect.element(groupButton).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Inspect config").query()).toBeNull();

  await userEvent.click(groupButton);
  await expect.element(groupButton).toHaveAttribute("aria-expanded", "true");
  const failedRow = screen.getByRole("button", { name: /Inspect config.*Failed/i });
  await expect.element(failedRow).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("exit status 1: missing file").query()).toBeNull();

  await userEvent.click(failedRow);
  await expect.element(screen.getByText("exit status 1: missing file")).toBeVisible();

  await screen.rerender(<OpenClawTranscript messages={messages} activityMode="expanded" />);
  await expect
    .element(screen.getByRole("button", { name: /Run activity.*1 failed/i }))
    .toHaveAttribute("aria-expanded", "true");
  await expect
    .element(screen.getByRole("button", { name: /Inspect config.*Failed/i }))
    .toHaveAttribute("aria-expanded", "false");
});

it("renders concurrent room Bots with live intermediate activity and per-Bot stop controls alongside sandboxed HTML previews", async () => {
  const environmentId = EnvironmentId.make("room-test");
  const stopped: string[] = [];
  const plannerAgent = { environmentId, bindingId: "gateway", agentId: "planner" };
  const reviewerAgent = { environmentId, bindingId: "gateway", agentId: "reviewer" };
  await using screen = await render(
    <OpenClawTranscript
      onStopMember={(memberId) => stopped.push(memberId)}
      messages={collaborationTranscriptMessages(
        [
          {
            id: "u-room",
            roomId: "room",
            ordinal: 1,
            at: 1000,
            author: { kind: "user", name: "You" },
            kind: "chat",
            text: "Build an interactive summary",
            mentions: ["planner", "reviewer"],
          },
          {
            id: "bot-chart",
            roomId: "room",
            ordinal: 2,
            at: 2000,
            author: { kind: "bot", memberId: "planner", agent: plannerAgent, name: "Planner" },
            kind: "chat",
            text: 'Here is the chart:\n```html\n<!doctype html>\n<style>body{font-family:sans-serif}</style>\n<div id="viz">Flight Timeline</div>\n```',
            mentions: [],
          },
        ],
        environmentId,
        [
          {
            id: "live-1",
            author: { kind: "bot", memberId: "planner", agent: plannerAgent, name: "Planner" },
            text: "",
            startedAt: 3000,
            tool: "query_calendar",
            canStop: true,
            activity: [
              {
                id: "step-a",
                at: 3100,
                kind: "tool",
                title: "Fetch Flights",
                status: "completed",
                text: "done",
              },
            ],
          },
          {
            id: "live-2",
            author: { kind: "bot", memberId: "reviewer", agent: reviewerAgent, name: "Reviewer" },
            text: "",
            startedAt: 3050,
            thinking: "Verifying timezone offsets",
            canStop: true,
          },
        ],
      )}
    />,
  );
  const iframe = screen.container.querySelector("iframe");
  expect(iframe).not.toBeNull();
  expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts");
  await userEvent.click(screen.getByRole("button", { name: "Show HTML source" }));
  await expect.element(screen.getByRole("button", { name: "Preview HTML" })).toBeVisible();

  await expect.element(screen.getByText(/query_calendar/)).toBeVisible();
  expect(screen.getByText("Fetch Flights").query()).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /query_calendar.*Run activity/i }));
  await expect.element(screen.getByText("Fetch Flights")).toBeVisible();
  await expect.element(screen.getByText("Verifying timezone offsets")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stop Reviewer" }));
  expect(stopped).toEqual(["reviewer"]);
});

it("auto-loads earlier bot history from an open subscription stream atom on scroll-up and preserves visible scroll anchoring", async () => {
  const makeBatch = (start: number, end: number) =>
    Array.from({ length: end - start + 1 }, (_, index) => {
      const n = start + index;
      return {
        id: `msg-${n}`,
        sourceMessageId: `src-${n}`,
        role: (n % 2 === 0 ? "assistant" : "user") as "assistant" | "user",
        at: n * 1000,
        text: `Message number ${n} with enough vertical height to overflow the viewport cleanly.`,
      };
    });

  let resolvePage: ((batch: ReturnType<typeof makeBatch>) => void) | null = null;
  const pagePromise = new Promise<ReturnType<typeof makeBatch>>((resolve) => {
    resolvePage = resolve;
  });
  let loadCalls = 0;
  let streamReleased = false;
  const historyStreamFamily = Atom.family((before: string) =>
    Atom.make(
      Stream.unwrap(
        Effect.acquireRelease(
          Effect.sync(() => {
            loadCalls += 1;
            return before;
          }),
          () =>
            Effect.sync(() => {
              streamReleased = true;
            }),
        ).pipe(
          Effect.as(
            Stream.concat(Stream.fromEffect(Effect.promise(() => pagePromise)), Stream.never),
          ),
        ),
      ),
    ).pipe(Atom.setIdleTTL(0)),
  );

  function Harness() {
    const [messages, setMessages] = useState(() => makeBatch(11, 24));
    const [earlier, setEarlier] = useState<string | null>("msg-11");
    const [loadingEarlier, setLoadingEarlier] = useState(false);
    const loadingRef = useRef(false);
    const scrollRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const readHistoryPage = useAtomQueryRunner(historyStreamFamily, {
      reportFailure: false,
      suspendOnWaiting: false,
    });

    const loadEarlier = async () => {
      if (loadingRef.current || !earlier) return;
      loadingRef.current = true;
      setLoadingEarlier(true);
      const result = await readHistoryPage(earlier);
      loadingRef.current = false;
      setLoadingEarlier(false);
      if (result._tag === "Success") {
        scroll.capturePrependAnchor();
        setMessages((current) => [...result.value, ...current]);
        setEarlier(null);
      }
    };

    const scroll = useBotTranscriptScroll({
      scrollRef,
      contentRef,
      scopeKey: "bot-scroll-test",
      hasData: true,
      hasMore: earlier !== null,
      loadingEarlier,
      historyError: null,
      leadingItemId: `${earlier ?? ""}:${messages[0]?.id ?? ""}`,
      onLoadEarlier: () => {
        void loadEarlier();
      },
    });

    return (
      <div
        style={{ position: "relative" }}
        data-scroll-to-end-visible={String(scroll.showScrollToEnd)}
      >
        {loadingEarlier ? (
          <div role="status" style={{ position: "absolute", top: "8px", left: "8px", zIndex: 10 }}>
            Loading…
          </div>
        ) : null}
        <div
          ref={scrollRef}
          data-testid="bot-scroll-viewport"
          style={{ height: "220px", overflowY: "auto" }}
          onScroll={scroll.onScroll}
          onWheel={scroll.onWheel}
        >
          <div ref={contentRef} style={{ padding: "12px" }}>
            <OpenClawTranscript messages={messages} />
          </div>
        </div>
      </div>
    );
  }

  await using screen = await render(<Harness />);
  const viewport = screen.getByTestId("bot-scroll-viewport").element() as HTMLDivElement;

  await vi.waitFor(() => {
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight + 100);
    expect(viewport.scrollTop).toBeGreaterThan(50);
  });

  // Scroll upward to the top edge (scrollTop = 0, where browsers disable native overflow anchoring).
  viewport.scrollTop = 0;
  viewport.dispatchEvent(new Event("scroll", { bubbles: true }));

  await vi.waitFor(() => {
    expect(loadCalls).toBe(1);
    expect(screen.getByRole("status").query()).not.toBeNull();
    expect(screen.container.querySelector("[data-scroll-to-end-visible='true']")).not.toBeNull();
  });

  const firstVisibleAnchor = screen.container.querySelector<HTMLElement>(
    '[data-bot-anchor="msg-11"]',
  );
  expect(firstVisibleAnchor).not.toBeNull();
  const offsetBefore =
    firstVisibleAnchor!.getBoundingClientRect().top - viewport.getBoundingClientRect().top;

  resolvePage!(makeBatch(1, 10));

  await expect.element(screen.getByText(/Message number 1 /)).toBeInTheDocument();
  expect(screen.getByRole("status").query()).toBeNull();
  const offsetAfter =
    firstVisibleAnchor!.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  expect(Math.abs(offsetAfter - offsetBefore)).toBeLessThan(1.5);
  expect(viewport.scrollTop).toBeGreaterThan(100);
  await vi.waitFor(() => {
    expect(streamReleased).toBe(true);
  });
});

it("renders optimistic sending/failed user bubbles with Retry and Dismiss and resolves cross-group quoteMessages", async () => {
  const retried: string[] = [];
  const dismissed: string[] = [];

  await using screen = await render(
    <OpenClawTranscript
      quoteMessages={[
        {
          id: "earlier-group-msg",
          sourceMessageId: "src-earlier",
          role: "assistant",
          senderLabel: "Planner",
          at: 1000,
          text: "Proposed migration checklist",
        },
      ]}
      onRetryMessage={(id) => retried.push(id)}
      onDismissMessage={(id) => dismissed.push(id)}
      messages={[
        {
          id: "optimistic:req-1",
          role: "user",
          at: 2000,
          text: "Looks good, proceeding now",
          replyToId: "src-earlier",
          delivery: { status: "sending" },
        },
        {
          id: "optimistic:req-2",
          role: "user",
          at: 3000,
          text: "Trigger deployment pipeline",
          delivery: {
            status: "failed",
            error: "Gateway connection reset",
            requestId: "req-2",
          },
        },
      ]}
    />,
  );

  await expect.element(screen.getByText("Looks good, proceeding now")).toBeVisible();
  await expect.element(screen.getByText(/Proposed migration checklist/)).toBeVisible();
  await expect.element(screen.getByText("Gateway connection reset")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(retried).toEqual(["req-2"]);

  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(dismissed).toEqual(["req-2"]);
});

it("renders semantic tool summaries, inline edit diffs, turn durations, subagent badges, resume dividers, truncated expansion controls and relative file chips", async () => {
  const environmentId = EnvironmentId.make("ux-test");
  const target = {
    environmentId,
    bindingId: "gateway",
    agentId: "main",
    sessionKey: "agent:main:main",
  };

  await using screen = await render(
    <OpenClawTranscript
      environmentId={environmentId}
      attachmentTarget={target}
      botLabel="OpenClaw"
      messages={[
        { id: "u-start", role: "user", at: 1_000, text: "Patch config and test" },
        {
          id: "tool-edit",
          role: "tool",
          runId: "run-ux",
          at: 4_000,
          text: "Updated src/config.ts",
          presentation: {
            kind: "tool",
            title: "Edit src/config.ts",
            category: "edit",
            filePath: "src/config.ts",
            diff: {
              oldText: "const port = 3000;\n",
              newText: "const port = 8080;\nconst secure = true;\n",
            },
            status: "completed",
          },
        },
        {
          id: "tool-cmd",
          role: "tool",
          runId: "run-ux",
          at: 9_000,
          text: "PASS",
          presentation: {
            kind: "tool",
            title: "Exec pnpm test",
            category: "command",
            command: "pnpm test",
            subagentCount: 2,
            status: "completed",
          },
        },
        {
          id: "bot-msg",
          sourceMessageId: "src-bot-msg",
          truncated: true,
          role: "assistant",
          runId: "run-ux",
          at: 13_000,
          text: "Updated `src/config.ts` and verified tests.",
        },
        {
          id: "sys-resumed",
          role: "system",
          at: 15_000,
          text: "Subagent completed",
          presentation: { kind: "resume", detail: "Subagent completed" },
        },
      ]}
    />,
  );

  await expect.element(screen.getByText(/· 12s/)).toBeVisible();
  await expect.element(screen.getByText("2 subagents")).toBeVisible();
  await expect.element(screen.getByText("Resumed")).toBeVisible();
  await expect.element(screen.getByText(/Subagent completed/)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Show full message" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "src/config.ts" })).toBeVisible();

  const summaryBtn = screen.getByRole("button", { name: /1 command · 1 edit/i });
  await expect.element(summaryBtn).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(summaryBtn);
  await expect.element(summaryBtn).toHaveAttribute("aria-expanded", "true");

  const editRow = screen.getByRole("button", { name: /Edit src\/config\.ts/i });
  expect(editRow.element().textContent).toContain("+2");
  expect(editRow.element().textContent).toContain("-1");
  await userEvent.click(editRow);
  await expect.element(screen.getByText("+ const port = 8080;")).toBeVisible();
  await expect.element(screen.getByText("- const port = 3000;")).toBeVisible();
});
