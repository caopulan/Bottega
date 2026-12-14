import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { scopedThreadKey, scopeThreadRef } from "@renaissancemind/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { SidebarThreadGroups } from "./SidebarThreadGroups";
import "../index.css";

it("groups the same thread ID on different hosts without surfacing filtered rows or alerts", async () => {
  const a = EnvironmentId.make("first");
  const b = EnvironmentId.make("second");
  const id = ThreadId.make("same-id");
  const first = {
    environmentId: a,
    id,
    title: "Project A",
    hasPendingUserInput: false,
    hasPendingApprovals: false,
  };
  const second = { ...first, environmentId: b, title: "Project B", hasPendingUserInput: true };
  const open = vi.fn();
  const tree = (current: EnvironmentId, filtered = false) => (
    <SidebarThreadGroups
      onOpen={open}
      labels={
        new Map([
          [a, "M1"],
          [b, "M4"],
        ])
      }
      threads={filtered ? [first] : [first, second]}
      currentKey={scopedThreadKey(scopeThreadRef(current, id))}
    />
  );
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const menu = (name: string) => page.getByRole("menuitem", { name });
  await using screen = await render(tree(a), { router: false });
  await button("New thread group").click();
  await userEvent.type(page.getByRole("textbox", { name: "Group name" }), "Study");
  await button("Save group").click();
  await expect.element(button(/Project A/)).toBeVisible();
  await screen.rerender(tree(b));
  await button("Group options").click();
  await menu("Add current thread").click();
  await button(/Project B/).click();
  expect(open).toHaveBeenCalledWith(scopeThreadRef(b, id));
  await button(/Study/).click();
  await expect.element(button(/Project B/)).not.toBeInTheDocument();
  await expect.element(page.getByLabelText("Needs your input")).toBeVisible();
  await screen.rerender(tree(a, true));
  await expect.element(page.getByLabelText("Needs your input")).not.toBeInTheDocument();
  await button(/Study/).click();
  await expect.element(button(/Project B/)).not.toBeInTheDocument();
  await screen.rerender(tree(a));
  await expect.element(button(/Project B/)).toBeVisible();
  await button("Group options").click();
  await menu("Pin group").click();
  await button("Group options").click();
  await menu("Unpin group").click();
  await button("Group options").click();
  await menu("Remove group and keep threads").click();
  await expect.element(button(/Study/)).not.toBeInTheDocument();
});
