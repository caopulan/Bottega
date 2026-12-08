import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@renaissancemind/contracts";
import { CHATGPT_USAGE_URL } from "@renaissancemind/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { UsageLimitCards } from "./UsageLimitCards";

const checkedAt = "2026-10-25T16:00:00.000Z";

function managedChatGpt(instanceId: string, displayName: string): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make("codex"),
    displayName,
    enabled: true,
    installed: true,
    version: "0.164.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported", message: "Track usage in ChatGPT." },
      externalUsage: { label: "ChatGPT usage", url: CHATGPT_USAGE_URL },
    },
  };
}

describe("UsageLimitCards ChatGPT usage card", () => {
  it("names the managed connections it covers", async () => {
    const presentations = new Map([
      [
        EnvironmentId.make("desk"),
        {
          entry: { target: { label: "Desk" } },
          serverConfig: {
            providers: [
              managedChatGpt("chatgpt_work", "ChatGPT Work"),
              managedChatGpt("chatgpt_personal", "ChatGPT Personal"),
            ],
          },
        },
      ],
    ]);
    await using screen = await render(
      <UsageLimitCards presentations={presentations} now={Date.parse(checkedAt)} />,
    );

    await expect.element(screen.getByText("ChatGPT Work on Desk", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByText("ChatGPT Personal on Desk", { exact: true }))
      .toBeVisible();
  });
});

describe("Subscription limit cards", () => {
  it("keeps each account’s balance and countdown in its own card across refreshes", async () => {
    function account(instanceId: string, usedPercent: number, resetsAt: string): ServerProvider {
      return {
        ...managedChatGpt(instanceId, instanceId),
        usageLimits: {
          checkedAt,
          windows: [{ id: "weekly", label: "Weekly", kind: "weekly", usedPercent, resetsAt }],
        },
      };
    }
    const presentations = new Map([
      [
        EnvironmentId.make("desk"),
        {
          entry: { target: { label: "Desk" } },
          serverConfig: {
            providers: [
              account("Work", 20, "2026-10-25T17:00:00.000Z"),
              account("Personal", 60, "2026-10-25T18:00:00.000Z"),
            ],
          },
        },
      ],
    ]);
    await using screen = await render(
      <UsageLimitCards presentations={presentations} now={Date.parse("2026-10-25T17:30:00Z")} />,
    );
    const work = screen.getByRole("region", { name: "Work", exact: true });
    const personal = screen.getByRole("region", { name: "Personal", exact: true });
    await expect.element(work.getByRole("button", { name: /80% left/ })).toBeVisible();
    await expect.element(personal.getByRole("button", { name: /40% left/ })).toBeVisible();
    await expect.element(personal.getByText(/30m/)).toBeVisible();
    await screen.rerender(
      <UsageLimitCards presentations={presentations} now={Date.parse("2026-10-25T18:00:00Z")} />,
    );
    await expect.element(personal.getByText(/30m/)).not.toBeInTheDocument();
    await expect.element(work.getByRole("button", { name: /80% left/ })).toBeVisible();
  });
});
