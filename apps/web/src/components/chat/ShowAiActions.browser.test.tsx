import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ShowAiDocumentCard } from "./ShowAiActions";

const document = {
  projectId: "project",
  pageId: "journal",
  title: "Field Journal",
  description: "Notes from the field.",
};
const board = { projectId: "project", pageId: "board", title: "Research Board" };

it("puts both destinations in the document's dropdown and opens the card body in the side panel", async () => {
  const opened: string[] = [];
  await using _screen = await render(
    <>
      {[document, board].map((target) => (
        <ShowAiDocumentCard
          key={target.pageId}
          page={target}
          openPanel={async () => {
            opened.push("panel/" + target.pageId);
          }}
          openDesktop={async () => {
            opened.push("desktop/" + target.pageId);
          }}
        />
      ))}
    </>,
  );
  const journal = page.getByRole("group", { name: "Field Journal" });
  const trigger = journal.getByRole("button", { name: "Open", exact: true });
  const side = page.getByRole("menuitem", { name: "Open in Bottega side panel" });
  const desktop = page.getByRole("menuitem", { name: "Open in ShowAI" });
  await expect.element(side).not.toBeInTheDocument();
  await expect.element(desktop).not.toBeInTheDocument();
  await trigger.click();
  await expect.element(side).toBeVisible();
  await expect.element(desktop).toBeVisible();
  expect(opened).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  await expect.element(side).not.toBeInTheDocument();
  await journal.getByText(document.description).click();
  await trigger.click();
  await side.click();
  await page
    .getByRole("group", { name: board.title })
    .getByRole("button", { name: "Open", exact: true })
    .click();
  await desktop.click();
  expect(opened).toEqual(["panel/journal", "panel/journal", "desktop/board"]);
});

it("shows only destinations available to this card", async () => {
  await using _screen = await render(
    <ShowAiDocumentCard page={board} openPanel={async () => {}} />,
  );
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect
    .element(page.getByRole("menuitem", { name: "Open in Bottega side panel" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Open in ShowAI" }))
    .not.toBeInTheDocument();
});
