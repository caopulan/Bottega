import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { OpenClawPanelTabs } from "./OpenClawPanelTabs";

it("shows every Gateway tool as a fixed tab", async () => {
  const selected: string[] = [];
  await using screen = await render(
    <OpenClawPanelTabs
      mode="inline"
      active="usage"
      controls={null}
      open
      maximized={false}
      select={(section) => selected.push(section)}
    />,
  );
  for (const label of ["Files", "Usage", "Plugins", "Automations", "Memory", "Skills", "Sessions"])
    await expect.element(screen.getByRole("button", { name: label, exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Usage", exact: true }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(screen.getByRole("button", { name: "Add panel surface" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Close Sessions" }))
    .not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Plugins", exact: true }));
  expect(selected).toEqual(["plugins"]);
});
