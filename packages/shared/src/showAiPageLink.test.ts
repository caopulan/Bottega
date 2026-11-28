import { describe, expect, it } from "vite-plus/test";
import {
  readShowAiPageMessage,
  showAiMcpCardTargets,
  showAiMcpCardRows,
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
    expect(showAiMcpCardTargets(resource, { structuredContent: { ok: true, data } })).toEqual([]);
    expect(
      showAiMcpCardTargets(resource, {
        structuredContent: { ok: true, data: { targets: [data.targets[0]] } },
      }),
    ).toEqual([board]);
    expect(
      showAiMcpCardTargets({ ...app, tool: "page_present" }, { _meta: { showaiPageCard: page } }),
    ).toEqual([]);
    expect(showAiMcpCardTargets(app, { isError: true, _meta: { showaiPageCard: page } })).toEqual(
      [],
    );
  });
  it("matches paths and descriptions to the original page or block, even when links come in a different order", () => {
    const first = { ...page, breadcrumb: ["Notebook", page.title], description: "First draft" };
    const second = { ...board, breadcrumb: ["Studio", board.title], blockTitle: "Sketch" };
    const targets = [
      {
        ...board,
        blockId: undefined,
        openUrl: "showai://project/project-b/page/page-a?blocks=block-1",
      },
      page,
    ];
    const result = {
      structuredContent: { ok: true, data: { targets } },
      _meta: { showaiCardGroup: { cards: [first, second] } },
    };
    expect(showAiMcpCardTargets(app, result)).toEqual([
      { ...board, breadcrumb: second.breadcrumb, description: "Sketch" },
      first,
    ]);
  });
  it("retains the plugin card for spacing controls, unsupported resources and inconsistent block links", () => {
    expect(
      showAiMcpCardTargets(app, { _meta: { showaiPageCard: { ...page, adjustSpacing: true } } }),
    ).toEqual([]);
    expect(
      showAiMcpCardTargets(
        { ...app, resourceUri: "ui://other/workbench-card-v15.html" },
        { _meta: { showaiPageCard: page } },
      ),
    ).toEqual([]);
    expect(
      showAiMcpCardTargets(app, {
        structuredContent: {
          ok: true,
          data: { ...board, openUrl: "showai://project/project-b/page/page-a?blocks=other" },
        },
      }),
    ).toEqual([]);
  });
  it("keeps remote workbench cards on their original host and recognizes local cards after reconnecting", () => {
    const result = { _meta: { showaiPageCard: page } };
    const remote = { inputSchema: { properties: { projectId: {}, pageId: {} } } };
    expect(showAiMcpCardRows(app, result, remote)).toEqual([]);
    expect(
      showAiMcpCardRows(
        app,
        { ...result, _meta: { ...result._meta, showaiCardDestination: "desktop" } },
        undefined,
      ),
    ).toHaveLength(1);
    const local = { inputSchema: { properties: { ...remote.inputSchema.properties, openIn: {} } } };
    const rows = showAiMcpCardRows(
      app,
      { structuredContent: { ok: true, data: { cards: [page, page, board] } } },
      local,
    );
    expect(rows.map((row) => row.page)).toEqual([page, page, board]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(3);
  });
});
