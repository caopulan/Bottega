import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { AgentWeeklyUsageGrid } from "./SidebarWeeklyUsage";

function presentations(providers: readonly ServerProvider[]) {
  return new Map([
    [
      EnvironmentId.make("test"),
      { entry: { target: { label: "Desk" } }, serverConfig: { providers } },
    ],
  ]);
}
const now = Date.parse("2026-09-03T11:00:00.000Z");

function provider(
  driver: "codex" | "claudeAgent",
  usedPercent: number,
  credits?: NonNullable<ServerProvider["usageLimits"]>["credits"],
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-09-03T11:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-09-03T11:00:00.000Z",
      windows: [
        {
          id: "weekly",
          kind: "weekly",
          label: "Weekly",
          usedPercent,
          resetsAt: "2026-09-06T12:00:00.000Z",
          windowDurationMins: 10_080,
        },
      ],
      ...(credits ? { credits } : {}),
    },
  };
}

describe("AgentWeeklyUsageGrid", () => {
  it("updates its rows, column count, and weekly pace with the provider snapshot", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 800);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    const container = document.createElement("div");
    container.style.width = "223px";
    await using screen = await render(
      <AgentWeeklyUsageGrid
        presentations={presentations([provider("codex", 32), provider("claudeAgent", 71)])}
        now={now}
      />,
      { container },
    );
    const region = () => screen.getByRole("region", { name: "Usage limits" });

    expect(getComputedStyle(region().element()).gridTemplateColumns.split(" ")).toHaveLength(2);
    expect(region().element().scrollWidth).toBeLessThanOrEqual(region().element().clientWidth);
    await expect
      .element(
        screen.getByRole("button", {
          name: "Codex: 68% left",
        }),
      )
      .toBeVisible();
    await expect.element(screen.getByText("68%", { exact: true })).toBeVisible();
    expect(
      screen
        .getByRole("button", { name: "Codex: 68% left" })
        .element()
        .querySelector<HTMLElement>('[data-slot="quota-fill"]')?.style.width,
    ).toBe("68%");
    expect(
      screen
        .getByRole("button", { name: "Codex: 68% left" })
        .element()
        .querySelector<HTMLElement>('[data-slot="quota-pace"]')?.style.left,
    ).toContain("43%");

    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([provider("claudeAgent", 71)])}
        now={now}
      />,
    );

    expect(getComputedStyle(region().element()).gridTemplateColumns.split(" ")).toHaveLength(1);
    expect(region().element().scrollWidth).toBeLessThanOrEqual(region().element().clientWidth);
    await expect.element(screen.getByRole("button", { name: "Claude: 29% left" })).toBeVisible();
    expect(
      screen
        .getByRole("button", { name: "Claude: 29% left" })
        .element()
        .querySelector<HTMLElement>('[data-slot="quota-fill"]')?.style.width,
    ).toBe("29%");
    await expect.element(screen.getByRole("button", { name: /^Codex:/ })).not.toBeInTheDocument();

    const withoutWeekly = provider("codex", 32);
    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          {
            ...withoutWeekly,
            usageLimits: {
              ...withoutWeekly.usageLimits!,
              windows: [
                {
                  id: "session",
                  kind: "session",
                  label: "Session",
                  usedPercent: 32,
                },
              ],
            },
          },
        ])}
        now={now}
      />,
    );

    await expect.element(region()).not.toBeInTheDocument();
  });

  it("opens only the hovered account when two accounts share a provider", async () => {
    await using screen = await render(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          { ...provider("codex", 32), displayName: "Work" },
          {
            ...provider("codex", 70),
            instanceId: ProviderInstanceId.make("codex-personal"),
            displayName: "Personal",
          },
          provider("claudeAgent", 71),
        ])}
        now={now}
      />,
    );

    const work = screen.getByRole("button", { name: "Work: 68% left" });
    const personal = screen.getByRole("button", { name: "Personal: 30% left" });
    await expect.element(work).toBeVisible();
    await expect.element(personal).toBeVisible();
    await work.hover();
    const details = page.getByRole("dialog");
    await expect.element(details.getByText("Work", { exact: true })).toBeVisible();
    await expect.element(details.getByText("Personal", { exact: true })).not.toBeInTheDocument();
    await expect.element(details.getByText("68%", { exact: true })).toBeVisible();

    await expect.element(details.getByText("Resets", { exact: true }).first()).toBeVisible();
    await expect.element(details.getByText("Even pace", { exact: true }).first()).toBeVisible();
    const desk = details.getByRole("img", { name: "Desk", exact: true });
    await expect.element(desk).toBeVisible();
    await desk.hover();
    await expect.element(page.getByText("Desk", { exact: true })).toBeVisible();

    await personal.hover();
    await expect.element(details.getByText("Personal", { exact: true })).toBeVisible();
    await expect.element(details.getByText("30%", { exact: true })).toBeVisible();
    await expect.element(details.getByText("Work", { exact: true })).not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Claude: 29% left" }).hover();
    await expect.element(page.getByRole("dialog").getByText("29%", { exact: true })).toBeVisible();
    await expect.element(details.getByText("Work", { exact: true })).not.toBeInTheDocument();
  });

  it("shows Codex remaining credits in place of 0% weekly usage and shrinks the bar to fit", async () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 800);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    const container = document.createElement("div");
    container.style.width = "223px";
    await using screen = await render(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          provider("codex", 100, { hasCredits: true, unlimited: false, balance: "1250.4" }),
          provider("claudeAgent", 71),
        ])}
        now={now}
      />,
      { container },
    );

    const region = screen.getByRole("region", { name: "Usage limits" });
    const codexButton = screen.getByRole("button", { name: "Codex: 1,250 credits left" });
    const claudeButton = screen.getByRole("button", { name: "Claude: 29% left" });

    await expect.element(codexButton).toBeVisible();
    await expect.element(screen.getByText("1,250 cr", { exact: true })).toBeVisible();
    expect(region.element().scrollWidth).toBeLessThanOrEqual(region.element().clientWidth);

    const codexMeterWidth = codexButton
      .element()
      .querySelector<HTMLElement>('[data-slot="quota-meter"]')!
      .getBoundingClientRect().width;
    const claudeMeterWidth = claudeButton
      .element()
      .querySelector<HTMLElement>('[data-slot="quota-meter"]')!
      .getBoundingClientRect().width;
    expect(codexMeterWidth).toBeGreaterThanOrEqual(20);
    expect(codexMeterWidth).toBeLessThan(claudeMeterWidth);

    await codexButton.hover();
    const details = page.getByRole("dialog");
    await expect.element(details.getByText("0%", { exact: true })).toBeVisible();
    await expect.element(details.getByText("Credits", { exact: true })).toBeVisible();
    await expect.element(details.getByText("1,250", { exact: true })).toBeVisible();

    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          provider("codex", 100, { hasCredits: true, unlimited: false, balance: "1180" }),
          provider("claudeAgent", 71),
        ])}
        now={now}
      />,
    );
    await expect
      .element(
        screen
          .getByRole("button", { name: "Codex: 1,180 credits left" })
          .getByText("1,180 cr", { exact: true }),
      )
      .toBeVisible();

    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          provider("codex", 100, { hasCredits: true, unlimited: true }),
          provider("claudeAgent", 71),
        ])}
        now={now}
      />,
    );
    await expect
      .element(
        screen
          .getByRole("button", { name: "Codex: Unlimited credits" })
          .getByText("∞", { exact: true }),
      )
      .toBeVisible();

    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          provider("codex", 32, { hasCredits: true, unlimited: false, balance: "1250" }),
        ])}
        now={now}
      />,
    );
    await expect
      .element(
        screen.getByRole("button", { name: "Codex: 68% left" }).getByText("68%", { exact: true }),
      )
      .toBeVisible();

    await screen.rerender(
      <AgentWeeklyUsageGrid
        presentations={presentations([
          provider("codex", 100, { hasCredits: false, unlimited: false, balance: "0" }),
        ])}
        now={now}
      />,
    );
    await expect
      .element(
        screen.getByRole("button", { name: "Codex: 0% left" }).getByText("0%", { exact: true }),
      )
      .toBeVisible();
  });
});
