import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawPanelTabs } from "./OpenClawPanelTabs";

it("opens a Gateway tool through the workspace add menu and closes an existing tab", async () => {
  const selected: string[] = [],
    closed: string[] = [];
  await using screen = await render(
    <OpenClawPanelTabs
      mode="inline"
      active="usage"
      tabs={["usage", "sessions"]}
      controls={null}
      open
      maximized={false}
      select={(section) => selected.push(section)}
      close={(sections) => closed.push(...sections)}
      move={() => {}}
    />,
  );
  await expect
    .element(screen.getByRole("button", { name: "Usage", exact: true }))
    .toHaveAttribute("aria-current", "page");
  await userEvent.click(screen.getByRole("button", { name: "Add panel surface" }));
  for (const label of ["Usage", "Plugins", "Automations", "Memory", "Skills", "Sessions"])
    await expect.element(screen.getByRole("menuitem", { name: new RegExp(label) })).toBeVisible();
  await userEvent.click(screen.getByRole("menuitem", { name: /Plugins/ }));
  expect(selected).toEqual(["plugins"]);
  await userEvent.click(screen.getByRole("button", { name: "Close Sessions" }));
  expect(closed).toEqual(["sessions"]);
});
