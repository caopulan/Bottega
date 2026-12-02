import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { ProjectLogosPreview } from "../../../test/previews/project-logos";
import { render } from "../../../test/render";

it("keeps only project headings fully above the viewport, including after a large scroll jump", async () => {
  await using screen = await render(<ProjectLogosPreview />);
  const viewport = screen.getByRole("region", { name: "项目列表" }).element();
  const bar = screen.getByRole("navigation", { name: "已卷出的项目" });
  const headings = [...viewport.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
  const moveToBottomEdge = (index: number, offset: number) => {
    const edge =
      viewport.scrollTop +
      headings[index]!.getBoundingClientRect().bottom -
      viewport.getBoundingClientRect().top;
    viewport.scrollTop = Math.ceil(edge) + offset;
  };
  const expectLogos = (count: number) =>
    vi.waitFor(() => {
      expect(
        bar
          .getByRole("button")
          .elements()
          .map((button) => button.getAttribute("aria-label")),
      ).toEqual(headings.slice(0, count).map((heading) => heading.getAttribute("aria-label")));
    });

  await expect.element(bar).not.toBeInTheDocument();
  moveToBottomEdge(14, 0);
  await expectLogos(15);
  const scroller = bar.element().firstElementChild!;
  expect(scroller.scrollLeft).toBeGreaterThan(0);
  await new Promise<void>((resolve) => {
    scroller.addEventListener("scroll", () => resolve(), { once: true });
    scroller.scrollLeft = 0;
  });
  moveToBottomEdge(17, 0);
  await expectLogos(18);
  expect(scroller.scrollLeft).toBe(0);

  moveToBottomEdge(2, -1);
  await expectLogos(2);
  moveToBottomEdge(2, 0);
  await expectLogos(3);
  await userEvent.click(bar.getByRole("button", { name: "Atlas" }));
  await expect.element(bar).not.toBeInTheDocument();
  expect(document.activeElement).toBe(headings[0]);
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(0));
});
