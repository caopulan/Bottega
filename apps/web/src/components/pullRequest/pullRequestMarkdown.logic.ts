import { changeRequestReferenceAutolinker } from "@renaissancemind/client-runtime/pull-request-references";
import { sourceControlClients } from "@renaissancemind/client-runtime/source-control-clients";
import type { Nodes } from "hast";

import {
  splitPullRequestBody as splitBody,
  type PullRequestBodySegment as BodySegment,
} from "@renaissancemind/client-runtime/pull-request-markdown";
import {
  markdownFootnoteCitations,
  markdownFootnoteLabels,
  markdownReferenceDefinitions,
  wordsHast,
  type MarkdownExtensions,
  type MarkdownFootnoteReference,
} from "~/markdown/wordsHast";

type FootnoteOptions = Pick<MarkdownExtensions, "footnotes" | "footnoteReferences">;
export type PullRequestBodySegment = BodySegment & { readonly footnoteOptions?: FootnoteOptions };

/** Render each attachment in place and number the citations as one document. */
export function splitPullRequestBody(body: string): ReadonlyArray<PullRequestBodySegment> {
  const segments = splitBody(body, markdownReferenceDefinitions);
  if (!body.includes("[^") || (segments.length === 1 && segments[0]?.kind === "markdown"))
    return segments;
  const labels = new Map(markdownFootnoteLabels(body).map((label) => [label.toLowerCase(), label]));
  if (labels.size === 0) return segments;
  const seen = new Map<string, MarkdownFootnoteReference>();
  const numberCitations = (segment: BodySegment): PullRequestBodySegment => {
    if (segment.kind !== "markdown") return segment;
    const citations = markdownFootnoteCitations(
      segment.sourceOffset === 0 ? segment.text.replace(/^\uFEFF/, "") : segment.text,
      labels,
    );
    if (citations.length === 0) return segment;
    const references = citations.map((label) => {
      const previous = seen.get(label);
      const reference = {
        number: previous?.number ?? seen.size + 1,
        occurrence: (previous?.occurrence ?? 0) + 1,
      };
      seen.set(label, reference);
      return reference;
    });
    // Only labels cited in this segment need stubs. The comment ends the last definition before indented code.
    const stubs = [...new Set(citations)].map((label) => `[^${label}]: .`).join("\n");
    const prefix = `${stubs}\n\n<!-- -->\n\n`;
    const bomLength = segment.sourceOffset === 0 && segment.text.startsWith("\uFEFF") ? 1 : 0;
    return {
      ...segment,
      text: prefix + segment.text.slice(bomLength),
      sourceOffset: segment.sourceOffset + bomLength - prefix.length,
      footnoteOptions: { footnotes: "omit", footnoteReferences: references },
    };
  };
  const numbered = segments.map(numberCitations);
  if (seen.size === 0) return segments;
  return [
    ...numbered,
    {
      id: "footnotes",
      kind: "markdown",
      text: body,
      sourceOffset: 0,
      footnoteOptions: { footnotes: "only" },
    },
  ];
}

const NO_EXTENSIONS: MarkdownExtensions = {};
const markdownExtensions = new Map<string, MarkdownExtensions>();

/**
 * One extension object per repository, so every comment of a pull request shares one markdown
 * renderer and its parse cache instead of parsing again on each render.
 */
export function pullRequestMarkdownExtensions(
  changeRequest: { readonly provider: string; readonly url: string } | null,
): MarkdownExtensions {
  if (changeRequest === null) return NO_EXTENSIONS;
  const repositoryUrl = sourceControlClients.parseChangeRequestUrl(changeRequest.url)?.link
    .repositoryUrl;
  if (repositoryUrl === undefined) return NO_EXTENSIONS;
  const key = `${changeRequest.provider}\u0000${repositoryUrl}`;
  let extensions = markdownExtensions.get(key);
  if (extensions === undefined) {
    extensions = {
      changeRequest: {
        repositoryUrl,
        autolinks: changeRequestReferenceAutolinker(changeRequest),
      },
      githubEmoji: changeRequest.provider === "github",
    };
    markdownExtensions.set(key, extensions);
  }
  return extensions;
}

const PREVIEW_MARKDOWN = {
  math: false,
  breaks: false,
  escapeHtml: false,
  insights: false,
  extensions: NO_EXTENSIONS,
};
const GITHUB_PREVIEW_MARKDOWN = {
  ...PREVIEW_MARKDOWN,
  extensions: { githubEmoji: true },
};

const PREVIEW_BLOCK_TAGS = new Set([
  "blockquote",
  "br",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "summary",
  "table",
  "td",
  "th",
  "tr",
  "ul",
]);

function commentPreviewText(node: Nodes): string {
  if (node.type === "text") return node.value;
  if (node.type === "element" && node.tagName === "img") {
    return typeof node.properties.alt === "string" ? node.properties.alt : "";
  }
  if (!("children" in node)) return "";
  const text = node.children.map(commentPreviewText).join("");
  return node.type === "element" && PREVIEW_BLOCK_TAGS.has(node.tagName) ? ` ${text} ` : text;
}

export function pullRequestCommentPreview(body: string, provider: string): string {
  const options = provider === "github" ? GITHUB_PREVIEW_MARKDOWN : PREVIEW_MARKDOWN;
  return commentPreviewText(wordsHast(body, options)).replace(/\s+/gu, " ").trim();
}
