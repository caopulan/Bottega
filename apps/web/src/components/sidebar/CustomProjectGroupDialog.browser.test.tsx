import appCss from "../../index.css?inline";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { CustomProjectGroupDialog } from "./CustomProjectGroupDialog";

describe("CustomProjectGroupDialog", () => {
  it("keeps dialog footer inside the popup card, focuses the name input, and preserves icon color", async () => {
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());

    await using screen = await render(
      <CustomProjectGroupDialog
        initial={null}
        onClose={vi.fn()}
        onSave={vi.fn().mockResolvedValue(true)}
      />,
    );

    const nameInput = screen.getByRole("textbox", { name: "Group name" });
    await expect.element(nameInput).toBeInTheDocument();
    await expect.element(nameInput).toHaveFocus();

    const popup = document.querySelector<HTMLElement>('[data-slot="dialog-popup"]')!;
    const footer = document.querySelector<HTMLElement>('[data-slot="dialog-footer"]')!;
    const popupRect = popup.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    expect(footerRect.top).toBeGreaterThanOrEqual(popupRect.top);
    expect(footerRect.bottom).toBeLessThanOrEqual(popupRect.bottom + 1);

    const iconButton = screen.getByRole("button", { name: "Choose group icon" }).element();
    const iconSvg = iconButton.querySelector("svg");
    expect(iconSvg?.getAttribute("class")).toContain("text-blue-600");
  });

  it("renders an image logo inside the icon button when editing an image-backed group", async () => {
    const dataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
    await using screen = await render(
      <CustomProjectGroupDialog
        initial={{ id: "group-rm", name: "RM", icon: { kind: "image", dataUrl } }}
        onClose={vi.fn()}
        onSave={vi.fn().mockResolvedValue(true)}
      />,
    );

    const iconButton = screen.getByRole("button", { name: "Choose group icon" }).element();
    const img = iconButton.querySelector("img");
    expect(img?.getAttribute("src")).toBe(dataUrl);
  });
});
