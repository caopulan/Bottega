import { parseBotLinkHref } from "@renaissancemind/shared/botLinks";
import { parseThreadLinkHref } from "@renaissancemind/shared/threadLinks";
import { parseMarkdownDocument } from "../../../lib/markdownDocument";

/** A notice can end with standalone actions. Embedded links stay in the native Markdown document. */
export function webhookLinkFooter(markdown: string) {
  const links: { href: string; label: string; offset: number }[] = [];
  const trimmed = markdown.trimEnd();
  if (!trimmed.endsWith(")") || !/(?:^|\n)[ \t]{0,3}\[/u.test(trimmed)) {
    return { body: markdown, links };
  }
  let end = trimmed.length;
  const blocks = parseMarkdownDocument(markdown).children;
  actions: for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (block?.type !== "paragraph") break;
    for (let j = block.children.length - 1; j >= 0; j--) {
      const node = block.children[j];
      if (node?.type === "text" && !node.value.trim()) continue;
      if (node?.type !== "link" || node.children.length !== 1 || node.children[0]?.type !== "text")
        break actions;
      const start = node.position?.start.offset;
      if (start === undefined || node.position?.end.offset !== end || markdown[start] !== "[")
        break actions;
      // Conversation links need the native Markdown block slot for the card.
      if (parseBotLinkHref(node.url) || parseThreadLinkHref(node.url)) break actions;
      if (!/^(?:https?:|mailto:|tel:)/iu.test(node.url)) break actions;
      const lineStart = markdown.lastIndexOf("\n", start - 1) + 1;
      if (markdown.slice(lineStart, start).trim()) break actions;
      links.push({ href: node.url, label: node.children[0].value, offset: start });
      end = markdown.slice(0, lineStart).trimEnd().length;
    }
  }
  return { body: links.length ? markdown.slice(0, end) : markdown, links: links.reverse() };
}
