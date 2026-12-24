import type { TokenFlowSelection } from "@renaissancemind/client-runtime/state/token-flow";
import type { EnvironmentId, TokenFlowReport } from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { TokenFlowPanel, type UnifiedTokenFlowState } from "./TokenFlowPanel";

const overviewReport: TokenFlowReport = {
  tokens: 10000,
  cached: 2000,
  output: 1500,
  cost: 0.12,
  unpriced: false,
  rows: [
    {
      name: "gemini-4-hydrogen",
      detail: "openclaw",
      tokens: 6000,
      cached: 1200,
      output: 900,
      cost: 0.07,
      unpriced: false,
    },
    {
      name: "kimi-k2.6",
      detail: "hermes",
      tokens: 4000,
      cached: 800,
      output: 600,
      cost: 0.05,
      unpriced: false,
    },
  ],
  count: 2,
  devices: [],
  bots: [
    {
      bot: "openclaw:main",
      agent: "openclaw",
      name: "笨笨",
      detail: "OpenClaw · main · gemini-4-hydrogen",
      sessionCount: 2,
      tokens: 6000,
      cached: 1200,
      output: 900,
      cost: 0.07,
      unpriced: false,
    },
    {
      bot: "hermes:default/feishu",
      agent: "hermes",
      name: "default / feishu",
      detail: "Hermes · default/feishu · kimi-k2.6",
      sessionCount: 1,
      tokens: 4000,
      cached: 800,
      output: 600,
      cost: 0.05,
      unpriced: false,
    },
  ],
  trend: [],
  timeZone: "UTC",
  updatedAt: "2026-12-20T10:00:00Z",
  stale: false,
  skippedLogs: 0,
};

function makePanelState(overrides: Partial<UnifiedTokenFlowState> = {}): UnifiedTokenFlowState {
  return {
    activeEntries: [],
    deviceOptions: [],
    selectedDevice: null,
    hasLocalDetails: true,
    hasBots: true,
    requests: [],
    report: overviewReport,
    isPending: false,
    isSyncing: false,
    error: null,
    activityText: "Local only",
    syncEnvironmentIds: [],
    settingsEnvironmentId: "env-1" as EnvironmentId,
    emptyState: null,
    matchDeviceForRow: () => undefined,
    selection: { view: "overview", offset: 0 },
    setSelection: () => {},
    selectDevice: () => {},
    isRefreshing: false,
    syncError: null,
    refresh: async () => {},
    ...overrides,
  };
}

it("renders OpenClaw and Hermes bots on Overview and drills into a bot's sessions and back", async () => {
  const selections: TokenFlowSelection[] = [];
  await using screen = await render(
    <TokenFlowPanel
      state={makePanelState({
        setSelection: (next) => {
          if (typeof next === "function") return;
          selections.push(next);
        },
      })}
    />,
  );

  await expect.element(screen.getByRole("button", { name: "Bots", exact: true })).toBeVisible();
  await expect.element(screen.getByText("笨笨")).toBeVisible();
  await expect.element(screen.getByText("default / feishu")).toBeVisible();

  await userEvent.click(screen.getByText("笨笨"));
  expect(selections.at(-1)).toEqual({
    view: "bots",
    bot: "openclaw:main",
    botName: "笨笨",
    offset: 0,
  });

  await screen.rerender(
    <TokenFlowPanel
      state={makePanelState({
        selection: { view: "bots", bot: "openclaw:main", botName: "笨笨", offset: 0 },
        report: {
          ...overviewReport,
          tokens: 6000,
          rows: [
            {
              bot: "openclaw:main",
              agent: "openclaw",
              name: "日报汇总",
              detail: "OpenClaw · 笨笨 · gemini-4-hydrogen",
              sessionId: "sess-1",
              tokens: 6000,
              cached: 1200,
              output: 900,
              cost: 0.07,
              unpriced: false,
            },
          ],
          count: 1,
          bots: [],
        },
        setSelection: (next) => {
          if (typeof next === "function") return;
          selections.push(next);
        },
      })}
    />,
  );

  await expect.element(screen.getByText("日报汇总")).toBeVisible();
  const allBots = screen.getByRole("button", { name: "All bots", exact: true });
  await expect.element(allBots).toBeVisible();
  await userEvent.click(allBots);
  expect(selections.at(-1)).toEqual({ view: "bots", offset: 0 });
});

it("renders the sandboxed Token Flow dashboard iframe without visibility:hidden and sizes to content", async () => {
  const reportWithDashboard: TokenFlowReport = {
    ...overviewReport,
    trend: [{ date: "2026-12-20", tokens: 10000, cost: 0.12 }],
    dashboard: {
      from: "2026-11-21",
      to: "2026-12-20",
      input: 8500,
      output: 1500,
      reasoning: 0,
      agents: [
        { name: "openclaw", tokens: 6000, cost: 0.07, unpriced: 0 },
        { name: "hermes", tokens: 4000, cost: 0.05, unpriced: 0 },
      ],
      models: [
        { name: "openclaw / gemini-4-hydrogen", tokens: 6000, cost: 0.07, unpriced: 0 },
        { name: "hermes / kimi-k2.6", tokens: 4000, cost: 0.05, unpriced: 0 },
      ],
      devices: [{ name: "Mac", tokens: 10000, cost: 0.12, unpriced: 0 }],
      deviceCount: 1,
      history: [],
    },
  };

  await using screen = await render(
    <TokenFlowPanel state={makePanelState({ report: reportWithDashboard })} />,
  );

  const iframe = screen.getByTitle("Token Flow");
  await expect.element(iframe).toBeVisible();
  await expect
    .poll(() => {
      const el = iframe.element();
      return {
        visibility: el.style.visibility,
        opacity: el.style.opacity,
        height: Number.parseInt(el.style.height, 10),
      };
    })
    .toEqual({
      visibility: "",
      opacity: "1",
      height: expect.any(Number),
    });
  expect(Number.parseInt(iframe.element().style.height, 10)).toBeGreaterThan(400);
});
