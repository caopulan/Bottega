import type { ShowAiPageTarget } from "@t3tools/contracts";
import * as Predicate from "effect/Predicate";

const idPattern = "[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}";
const id = new RegExp("^" + idPattern + "$");
const pageLinkPattern = new RegExp(
  "^showai://project/(" +
    idPattern +
    ")/page/(" +
    idPattern +
    ")(?:\\?blocks=(" +
    idPattern +
    "))?$",
);

export function showAiWorkbenchTarget(
  rawUrl: string,
  origin: string,
): { page?: ShowAiPageTarget } | null {
  const url = URL.parse(rawUrl);
  if (
    !url ||
    url.origin !== origin ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.hash
  )
    return null;
  const query = url.searchParams;
  if (query.get("t3Workbench") === "1") {
    return query.has("page") || query.has("project") || query.has("blocks") || query.has("t3Page")
      ? null
      : {};
  }
  if (query.get("t3Page") !== "1") return null;
  const block = query.get("blocks");
  const projectId = query.get("project");
  const pageId = query.get("page");
  if (
    !projectId ||
    !id.test(projectId) ||
    !pageId ||
    !id.test(pageId) ||
    (block !== null && !id.test(block))
  )
    return null;
  return { page: { projectId, pageId, ...(block && { blockId: block }) } };
}

function readPageLink(url: string): ShowAiPageTarget | null {
  const match = pageLinkPattern.exec(url);
  if (!match?.[1] || !match[2]) return null;
  return { projectId: match[1], pageId: match[2], ...(match[3] ? { blockId: match[3] } : {}) };
}

export function isShowAiPageLink(value: string): boolean {
  return pageLinkPattern.test(value);
}

export function showAiPageMessage(projectId: string, pageId: string, title: string): string {
  const label = title.replace(/[[\]\r\n]/g, " ").trim() || "ShowAI";
  return "[" + label + "](showai://project/" + projectId + "/page/" + pageId + ")";
}

export interface ShowAiCardTarget extends ShowAiPageTarget {
  readonly title: string;
}

export function readShowAiPageMessage(text: string) {
  const match = text.trim().match(/^\[([^\]\r\n]+)\]\(([^\s)]+)\)$/);
  const page = match?.[2] && readPageLink(match[2]);
  return page && match?.[1] ? { ...page, title: match[1], url: match[2]! } : null;
}

export function showAiMcpCardTargets(
  app: { readonly tool: string; readonly resourceUri: string },
  result:
    | {
        readonly isError?: boolean | undefined;
        readonly structuredContent?: unknown;
        readonly _meta?: unknown;
      }
    | undefined,
): ReadonlyArray<ShowAiCardTarget> {
  if (
    !result ||
    result.isError ||
    app.tool !== "card_present" ||
    !/^ui:\/\/showai\/(?:saved-page-card|workbench-card)(?:-v\d+)?\.html$/.test(app.resourceUri)
  )
    return [];
  const structured = result.structuredContent;
  const data =
    Predicate.isObject(structured) && structured.ok === true && Predicate.isObject(structured.data)
      ? structured.data
      : null;
  const meta = Predicate.isObject(result._meta) ? result._meta : null;
  const group = meta?.showaiCardGroup;
  const cards: ReadonlyArray<unknown> = Array.isArray(data?.targets)
    ? data.targets
    : Array.isArray(data?.cards)
      ? data.cards
      : Predicate.isObject(group) && Array.isArray(group.cards)
        ? group.cards
        : [meta?.showaiPageCard ?? data];
  return cards.flatMap((card) => {
    if (
      !Predicate.isObject(card) ||
      typeof card.projectId !== "string" ||
      typeof card.pageId !== "string" ||
      typeof card.title !== "string"
    )
      return [];
    const base = "showai://project/" + card.projectId + "/page/" + card.pageId;
    const url =
      card.openUrl ?? (card.blockId === undefined ? base : base + "?blocks=" + card.blockId);
    const target = typeof url === "string" && readPageLink(url);
    return target && target.projectId === card.projectId && target.pageId === card.pageId
      ? [{ ...target, title: card.title }]
      : [];
  });
}
