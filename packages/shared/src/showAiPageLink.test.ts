import { describe, expect, it } from "vite-plus/test";
import {
  readShowAiPageMessage,
  showAiMcpCardTargets,
  showAiPageMessage,
  showAiWorkbenchTarget,
} from "./showAiPageLink.ts";

const page = { projectId: "project-a", pageId: "page-a", title: "First page" };
const board = { projectId: "project-b", pageId: "page-a", title: "Notes", blockId: "block-1" };
const app = { tool: "card_present", resourceUri: "ui://showai/workbench-card-v15.html" };

describe("ShowAI card targets", () => {
  it("recognizes workbench and page popups only on the linked origin", () => {
    const origin = "http://localhost:5173";
    const workbench = origin + "/?t3Workbench=1";
    const editor = origin + "/?project=project-a&page=page-a&t3Page=1";
    expect(showAiWorkbenchTarget(workbench, origin)).toEqual({});
    expect(showAiWorkbenchTarget(editor, origin)).toEqual({
      page: { projectId: "project-a", pageId: "page-a" },
    });
    expect(showAiWorkbenchTarget(editor + "&blocks=chapter-1", origin)?.page?.blockId).toBe(
      "chapter-1",
    );
    for (const invalid of [
      workbench + "&page=page-a",
      editor + "#elsewhere",
      editor + "&blocks=",
      origin + "/",
    ]) {
      expect(showAiWorkbenchTarget(invalid, origin)).toBeNull();
    }
    expect(showAiWorkbenchTarget(editor, "http://localhost:5174")).toBeNull();
  });
  it("reads sent page cards and block references", () => {
    expect(
      readShowAiPageMessage(showAiPageMessage(page.projectId, page.pageId, page.title)),
    ).toMatchObject(page);
    expect(
      readShowAiPageMessage("[Notes](showai://project/project-b/page/page-a?blocks=block-1)"),
    ).toMatchObject(board);
    expect(readShowAiPageMessage("[Notes](https://example.com)")).toBeNull();
  });
  it("reads the stable plugin's single card and preserves the order of a group", () => {
    expect(showAiMcpCardTargets(app, { structuredContent: { ok: true, data: page } })).toEqual([
      page,
    ]);
    expect(
      showAiMcpCardTargets(app, {
        structuredContent: { ok: true, data: { cards: [board, page] } },
      }),
    ).toEqual([board, page]);
    expect(showAiMcpCardTargets(app, { _meta: { showaiPageCard: board } })).toEqual([board]);
  });
  it("takes ids from saved cards and checks the original link before using a linked target", () => {
    const resource = { ...app, resourceUri: "ui://showai/saved-page-card-v5.html" };
    const data = {
      targets: [
        { ...board, openUrl: "showai://project/project-b/page/page-a?blocks=block-1" },
        { ...page, openUrl: "showai://project/other/page/page-a" },
        { ...page, openUrl: "http://localhost:3000" },
      ],
    };
    expect(showAiMcpCardTargets(resource, { structuredContent: { ok: true, data } })).toEqual([
      board,
    ]);
    expect(
      showAiMcpCardTargets({ ...app, tool: "page_present" }, { _meta: { showaiPageCard: page } }),
    ).toEqual([]);
    expect(showAiMcpCardTargets(app, { isError: true, _meta: { showaiPageCard: page } })).toEqual(
      [],
    );
  });
});
