import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { render } from "../../../../test/render";
import { OpenClawToolLinks } from "./OpenClawToolLinks";

it("opens the sidebar tools for the current assistant and its selected child conversation", async () => {
  const conversation = "agent:research:review";
  await using screen = await render(
    <OpenClawToolLinks
      target={{
        env: EnvironmentId.make("mac"),
        agent: { bindingId: "gateway", agentId: "research" },
      }}
      conversation={conversation}
      selected="memory"
    />,
  );
  for (const [name, panel] of [
    ["Usage", "usage"],
    ["Plugins", "plugins"],
    ["Automations", "automations"],
    ["Memory", "memory"],
    ["Skills", "skills"],
    ["Sessions", "sessions"],
  ] as const) {
    const link = screen.getByRole("link", { name });
    await expect.element(link).toBeVisible();
    const url = new URL(link.element().getAttribute("href") ?? "", location.origin);
    expect(url.pathname).toBe("/bots");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      env: "mac",
      claw: "gateway",
      agent: "research",
      conversation,
      panel,
    });
  }
  await expect
    .element(screen.getByRole("link", { name: "Memory" }))
    .toHaveAttribute("aria-current", "page");
});
