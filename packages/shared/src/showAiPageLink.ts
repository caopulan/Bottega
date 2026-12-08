import type { ShowAiPageTarget } from "@renaissancemind/contracts";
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

export function showAiPageUrl(page: ShowAiPageTarget): string {
  return (
    "showai://project/" +
    page.projectId +
    "/page/" +
    page.pageId +
    (page.blockId ? "?blocks=" + page.blockId : "")
  );
}

export function showAiPageMessage(projectId: string, pageId: string, title: string): string {
  const label = title.replace(/[[\]\r\n]/g, " ").trim() || "ShowAI";
  return "[" + label + "](" + showAiPageUrl({ projectId, pageId }) + ")";
}

export interface ShowAiCardTarget extends ShowAiPageTarget {
  readonly title: string;
  readonly breadcrumb?: readonly string[];
  readonly description?: string;
}

export function readShowAiPageMessage(text: string) {
  const match = text.trim().match(/^\[([^\]\r\n]+)\]\(([^\s)]+)\)$/);
  const page = match?.[2] && readPageLink(match[2]);
  return page && match?.[1] ? { ...page, title: match[1], url: match[2]! } : null;
}

type AppReference = { readonly tool: string; readonly resourceUri: string };

export function isShowAiSavedPageCard(app: AppReference): boolean {
  return (
    app.tool === "card_present" &&
    /^ui:\/\/showai\/(?:saved-page-card|workbench-card)(?:-v\d+)?\.html$/.test(app.resourceUri)
  );
}

function readCardTarget(card: unknown): ShowAiCardTarget | null {
  if (
    !Predicate.isObject(card) ||
    typeof card.projectId !== "string" ||
    typeof card.pageId !== "string" ||
    typeof card.title !== "string" ||
    (card.blockId !== undefined && typeof card.blockId !== "string")
  )
    return null;
  const url =
    card.openUrl ??
    showAiPageUrl({
      projectId: card.projectId,
      pageId: card.pageId,
      ...(card.blockId !== undefined && { blockId: card.blockId }),
    });
  const target = typeof url === "string" && readPageLink(url);
  if (
    !target ||
    target.projectId !== card.projectId ||
    target.pageId !== card.pageId ||
    (card.blockId !== undefined && card.blockId !== target.blockId)
  )
    return null;
  const path = card.breadcrumb;
  const description =
    typeof card.description === "string" && card.description ? card.description : card.blockTitle;
  return {
    ...target,
    title: card.title,
    ...(Array.isArray(path) &&
    path.length &&
    path.every((part): part is string => typeof part === "string")
      ? { breadcrumb: path }
      : {}),
    ...(typeof description === "string" && description ? { description } : {}),
  };
}

type CardResult = {
  readonly isError?: boolean | undefined;
  readonly structuredContent?: unknown;
  readonly _meta?: unknown;
};

export function showAiMcpCardTargets(
  app: AppReference,
  result: CardResult | undefined,
): ReadonlyArray<ShowAiCardTarget> {
  if (!result || result.isError || !isShowAiSavedPageCard(app)) return [];
  const structured = result.structuredContent;
  const data =
    Predicate.isObject(structured) && structured.ok === true && Predicate.isObject(structured.data)
      ? structured.data
      : null;
  const meta = Predicate.isObject(result._meta) ? result._meta : null;
  const presentation = meta?.showaiCardGroup ?? meta?.showaiPageCard ?? data;
  if (
    !Predicate.isObject(presentation) ||
    presentation.adjustSpacing === true ||
    data?.adjustSpacing === true
  )
    return [];
  const cards = Array.isArray(presentation.cards) ? presentation.cards : [presentation];
  const details = cards.map(readCardTarget);
  if (!Array.isArray(data?.targets)) return details.every((card) => card !== null) ? details : [];
  const byUrl = new Map(
    details.filter((card) => card !== null).map((card) => [showAiPageUrl(card), card]),
  );
  const targets = data.targets.map(readCardTarget);
  if (!targets.every((card) => card !== null)) return [];
  return targets.map((card, index) => {
    const url = showAiPageUrl(card);
    const detail = details[index];
    return { ...(detail && showAiPageUrl(detail) === url ? detail : byUrl.get(url)), ...card };
  });
}

export function showAiMcpCardRows(
  app: AppReference,
  result: CardResult | undefined,
  tool: unknown,
) {
  const meta = result?._meta;
  const schema = Predicate.isObject(tool) ? tool.inputSchema : null;
  const properties = Predicate.isObject(schema) ? schema.properties : null;
  // The remote editor shares the workbench card URI but has its own content library.
  const local =
    app.resourceUri.startsWith("ui://showai/saved-page-card") ||
    (Predicate.isObject(meta) &&
      (meta.showaiCardDestination === "desktop" ||
        typeof meta.showaiNavigationScope === "string")) ||
    (Predicate.isObject(properties) && ("openIn" in properties || "adjustSpacing" in properties));
  if (!local) return [];
  const pages = showAiMcpCardTargets(app, result);
  const occurrences = new Map<string, number>();
  return pages.map((page) => {
    const url = showAiPageUrl(page);
    const count = occurrences.get(url) ?? 0;
    occurrences.set(url, count + 1);
    return { key: url + "#" + count, page };
  });
}
