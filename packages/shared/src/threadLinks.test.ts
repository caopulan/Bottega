import { describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId, type ScopedThreadRef } from "@renaissancemind/contracts";
import { mFallback } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

import {
  formatHostedThreadLink,
  formatThreadLink,
  guessThreadLinkRef,
  replaceThreadLinks,
  hostedThreadLink,
  parseThreadLinkHref,
  threadLinkCandidates,
  threadLinkRefs,
} from "./threadLinks.ts";
import { relabelThreadLinks } from "./threadLinksCopy.ts";

const ref = (environmentId: string, threadId = "chat-1") => ({
  environmentId: EnvironmentId.make(environmentId),
  threadId: ThreadId.make(threadId),
});
const v1 = (threadId: string) => ({ environmentId: null, threadId: ThreadId.make(threadId) });
const local = EnvironmentId.make("local");
const titlesIn =
  (titles: Record<string, Record<string, string>>) =>
  ({ environmentId, threadId }: ScopedThreadRef) =>
    titles[environmentId]?.[threadId];
const japanese: MFunctionType = (encodedMsg, options) => {
  const english = mFallback(encodedMsg, options);
  return (
    english === "Thread no longer available" ? "スレッドは利用できなくなりました" : english
  ) as typeof english;
};

describe("thread link destinations", () => {
  it("names a v1 link's thread in the message's environment, as written and then decoded", () => {
    expect(threadLinkCandidates(v1("provider%3A1"), local)).toEqual([
      ref("local", "provider%3A1"),
      ref("local", "provider:1"),
    ]);
  });

  it("opens the unique matching chat in another environment for a v1 link", () => {
    const destination = ref("remote");
    expect(guessThreadLinkRef(v1("chat-1"), [ref("local", "other-chat"), destination])).toEqual(
      destination,
    );
  });

  it("opens a v2 link only in its own environment", () => {
    const there = ref("there", "a%3A1");
    expect(threadLinkCandidates(there, local)).toEqual([there, ref("there", "a:1")]);
    expect(guessThreadLinkRef(there, [ref("elsewhere", "a%3A1"), ref("elsewhere", "a:1")])).toBe(
      null,
    );
  });

  it("leaves ambiguous or missing destinations unresolved", () => {
    const link = v1("provider%3A1");
    const literal = ref("remote", "provider%3A1");
    const decoded = ref("remote", "provider:1");
    expect(
      guessThreadLinkRef(link, [literal, ref("other-remote", literal.threadId), decoded]),
    ).toBeNull();
    expect(guessThreadLinkRef(link, [decoded, ref("other-remote", decoded.threadId)])).toBeNull();
    expect(guessThreadLinkRef(link, [ref("remote", "other-chat")])).toBeNull();
  });
});

describe("thread links", () => {
  it("takes the ids verbatim, percent escapes included", () => {
    expect(parseThreadLinkHref("bottega-thread://v1/mcp:1234")).toEqual(v1("mcp:1234"));
    expect(parseThreadLinkHref("bottega-thread://v1/thread:delegated-task:mcp%3A1")).toEqual(
      v1("thread:delegated-task:mcp%3A1"),
    );
    expect(parseThreadLinkHref("bottega-thread://v2/env-1/thread:a/b%3A1")).toEqual(
      ref("env-1", "thread:a/b%3A1"),
    );
    expect(parseThreadLinkHref("t3-thread://v1/mcp:1234")).toEqual(v1("mcp:1234"));
    expect(parseThreadLinkHref("t3-thread://v2/env-1/thread:a/b%3A1")).toEqual(
      ref("env-1", "thread:a/b%3A1"),
    );
  });

  it("rejects other links and an empty id", () => {
    expect(parseThreadLinkHref("https://bottega.renaissancemind.ai")).toBeNull();
    expect(parseThreadLinkHref("bottega-thread://v1/")).toBeNull();
    expect(parseThreadLinkHref("bottega-thread://v1/ ")).toBeNull();
    expect(parseThreadLinkHref("bottega-thread://v2/env-1")).toBeNull();
    expect(parseThreadLinkHref("bottega-thread://v2/env-1/")).toBeNull();
    expect(parseThreadLinkHref("bottega-thread://v2//chat-1")).toBeNull();
  });

  it("resolves a percent-encoded id when the id as written names no thread", () => {
    const title = titlesIn({ local: { "thread:project:1": "Decoded", "provider%3A1": "Literal" } });
    expect(
      relabelThreadLinks(
        "[a](bottega-thread://v1/thread%3Aproject%3A1) [b](bottega-thread://v1/provider%3A1)",
        local,
        title,
      ),
    ).toBe(
      "[Decoded](bottega-thread://v1/thread:project:1) [Literal](bottega-thread://v1/provider%3A1)",
    );
    const untitled = titlesIn({ local: { "a%3A1": "", "a:1": "Other" } });
    expect(relabelThreadLinks("[Kept](bottega-thread://v1/a%3A1)", local, untitled)).toBe(
      "[Kept](bottega-thread://v1/a%3A1)",
    );
  });

  it("titles a v2 link from its own environment and writes it with that title", () => {
    const title = titlesIn({ local: { t1: "Here" }, there: { t1: "There" } });
    expect(
      relabelThreadLinks(
        "<bottega-thread://v2/there/t1> and [old](bottega-thread://v2/local/t1)",
        local,
        title,
      ),
    ).toBe("[There](bottega-thread://v2/there/t1) and [Here](bottega-thread://v2/local/t1)");
  });

  it("reads an angle-bracketed destination as the labeled link, not an autolink", () => {
    const title = titlesIn({ local: { t1: "Here" }, there: { t1: "There" } });
    expect(
      relabelThreadLinks(
        "[old](<bottega-thread://v2/there/t1>) and [older](<bottega-thread://v2/local/t1>)",
        local,
        title,
      ),
    ).toBe("[There](bottega-thread://v2/there/t1) and [Here](bottega-thread://v2/local/t1)");
    expect(
      relabelThreadLinks("[Kept label](<bottega-thread://v2/local/t1>)", local, () => undefined),
    ).toBe("Kept label");
    expect(threadLinkRefs("[a](<bottega-thread://v2/there/t2>)", local)).toEqual([
      ref("there", "t2"),
    ]);
    for (const threadId of ["mcp:launch:qa(1)", "mcp:launch:qa)"]) {
      const thread = ref("there", threadId);
      const link = formatThreadLink(thread, "Original");
      expect(link).toBe(`[Original](<bottega-thread://v2/there/${threadId}>)`);
      expect(threadLinkRefs(link, local)).toEqual([thread]);
      expect(relabelThreadLinks(link, local, () => "Renamed")).toBe(
        `[Renamed](<bottega-thread://v2/there/${threadId}>)`,
      );
      expect(relabelThreadLinks(link, local, () => undefined)).toBe("Original");
    }
  });

  it("turns a v2 link it cannot resolve into plain text, never the raw link", () => {
    expect(
      relabelThreadLinks(
        "<bottega-thread://v2/there/t1>, <bottega-thread://v2/local/t1>, [Old title](bottega-thread://v2/there/t1)",
        local,
        () => undefined,
      ),
    ).toBe("Thread on another machine, Thread no longer available, Old title");
    expect(relabelThreadLinks("[Old](bottega-thread://v1/t1)", local, () => undefined)).toBe(
      "[Old](bottega-thread://v1/t1)",
    );
    expect(
      relabelThreadLinks("See <bottega-thread://v1/gone>", local, () => undefined, japanese),
    ).toBe("See スレッドは利用できなくなりました");
  });

  it("leaves links inside code spans and fences as written", () => {
    const markdown = [
      "Live [old](bottega-thread://v1/t1), literal `[old](bottega-thread://v1/t1)`.",
      "```md",
      "<bottega-thread://v2/local/t1>",
      "```",
      "After <bottega-thread://v2/local/t1>",
    ].join("\n");
    expect(relabelThreadLinks(markdown, local, () => "New")).toBe(
      [
        "Live [New](bottega-thread://v1/t1), literal `[old](bottega-thread://v1/t1)`.",
        "```md",
        "<bottega-thread://v2/local/t1>",
        "```",
        "After [New](bottega-thread://v2/local/t1)",
      ].join("\n"),
    );
  });

  it("reads fences next to lists as Markdown does", () => {
    const link = (id: string) => `<t3-thread://v2/local/${id}>`;
    const refs = (lines: string[]) =>
      threadLinkRefs(lines.join("\n"), local).map(({ threadId }) => threadId);
    expect(refs(["- See " + link("item"), "```", link("code"), "```", link("after")])).toEqual([
      "item",
      "after",
    ]);
    // A list item's own fence ends with the item, so the next column-one fence opens new code.
    expect(refs(["- ```", "  " + link("code"), link("prose"), "```", link("late")])).toEqual([
      "prose",
    ]);
    // An HTML block runs to the next blank line and takes the first fence marker with it.
    expect(refs(["<div>", "```", "</div>", "", "- " + link("item"), "```", link("code")])).toEqual([
      "item",
    ]);
  });

  it("lists the threads a message's links can name, outside code", () => {
    expect(
      threadLinkRefs(
        "<bottega-thread://v2/there/t1> [a](bottega-thread://v1/t%3A2) `<bottega-thread://v2/code/t3>`",
        local,
      ),
    ).toEqual([ref("there", "t1"), ref("local", "t%3A2"), ref("local", "t:2")]);
  });

  it("lists a message's thread links on runtimes whose matchAll omits named groups, such as Hermes", () => {
    const matchAll = String.prototype.matchAll;
    using _hermes = vi.spyOn(String.prototype, "matchAll").mockImplementation(function (
      this: string,
      regexp: RegExp,
    ) {
      return matchAll.call(this, regexp).map((match) => {
        delete match.groups;
        return match;
      });
    });
    expect(
      threadLinkRefs("<bottega-thread://v2/local/t1> [a](bottega-thread://v2/there/t2)", local),
    ).toEqual([ref("local", "t1"), ref("there", "t2")]);
  });

  it("writes a titleless autolink that opens that exact thread", () => {
    const link = formatThreadLink(ref("env-1", "thread:delegated-task:mcp%3A1"));
    expect(link).toBe("<bottega-thread://v2/env-1/thread:delegated-task:mcp%3A1>");
    expect(parseThreadLinkHref(link.slice(1, -1))).toEqual(
      ref("env-1", "thread:delegated-task:mcp%3A1"),
    );
  });

  it("formats a label that would otherwise break the Markdown link", () => {
    expect(formatThreadLink(ref("e", "t1"), "Fix [ci] \\ build")).toBe(
      "[Fix ci build](bottega-thread://v2/e/t1)",
    );
    expect(formatThreadLink(ref("e", "t1"), " ] ")).toBe("<bottega-thread://v2/e/t1>");
  });

  it.each([
    ['<span title="`">note</span>', "`code`"],
    ['```<b title="`">', ""],
    [
      '<span title="` > [Hidden](bottega-thread://v2/env/attribute)">note</span>',
      "`[Hidden](bottega-thread://v2/env/code)`",
    ],
    ['<div title="``">\n', "`[Hidden](bottega-thread://v2/env/code)`"],
  ])("rewrites links after HTML attribute backticks (%s)", (html, code) => {
    const markdown = `${html} [Thread](bottega-thread://v2/env/id) ${code}`;
    expect(replaceThreadLinks(markdown, (link, label) => `{${link.threadId}: ${label}}`)).toBe(
      `${html} {id: Thread} ${code}`,
    );
  });

  it("keeps code spans inside a raw HTML block literal when a fence follows", () => {
    const markdown =
      '<div title="`">\n`[Code](bottega-thread://v2/env/code)` [Live](bottega-thread://v2/env/live)\n</div>\n\n```\nx\n```';
    expect(replaceThreadLinks(markdown, (link) => `{${link.threadId}}`)).toBe(
      markdown.replace("[Live](bottega-thread://v2/env/live)", "{live}"),
    );
  });

  it("ends a raw HTML block's code-span search at the block", () => {
    const markdown =
      '<script title="`">\n`\n</script>\n[Live](bottega-thread://v2/env/live) `\n\n```\nx\n```';
    expect(replaceThreadLinks(markdown, (link) => `{${link.threadId}}`)).toBe(
      markdown.replace("[Live](bottega-thread://v2/env/live)", "{live}"),
    );
  });

  it("keeps an escaped HTML opener's backtick as a code span", () => {
    const markdown = '\\<span title="`"> [Thread](bottega-thread://v2/env/id) `';
    expect(replaceThreadLinks(markdown, () => "chip")).toBe(markdown);
  });

  it("leaves tag-like text inside a fence unmasked", () => {
    const markdown = '~~~\n<span title="`\n~~~\n[Live](bottega-thread://v2/env/live) `">';
    expect(replaceThreadLinks(markdown, (link) => `{${link.threadId}}`)).toBe(
      '~~~\n<span title="`\n~~~\n{live} `">',
    );
  });

  it("leaves tag-like text inside a code span unmasked", () => {
    const markdown = '`<span title="`"> [Live](bottega-thread://v2/env/live) `x`';
    expect(replaceThreadLinks(markdown, (link) => `{${link.threadId}}`)).toBe(
      '`<span title="`"> {live} `x`',
    );
  });

  it.each([
    String.raw`[Example](http://localhost:3773/threads/there/t1 "say \"hi\"")`,
    String.raw`[http://localhost:3773/threads/there/t1](https://example.com 'a \'b')`,
    "[http://localhost:3773/threads/there/t1](bottega-thread://v2/there/t2 (My Title))",
    "[http://localhost:3773/threads/there/t1](bottega-thread://v2/there/t2 (first\nsecond))",
    '[Example](http://localhost:3773/threads/there/t1 "first\r\nsecond")',
  ])("keeps titled Markdown intact: %s", (markdown) => {
    expect(replaceThreadLinks(markdown, () => "[There](bottega-thread://v2/there/t1)")).toBe(
      markdown,
    );
  });

  it.each([
    ["(", ")"],
    ['"', '"'],
    ["'", "'"],
  ])("replaces bare thread URLs after a blank line in a %s...%s title", (open, close) => {
    for (const blankLine of ["\r\r", "\n\n", "\n \t\n", "\r\n\r\n"]) {
      const markdown = `[x](https://example.com ${open}a${blankLine}http://localhost:3773/threads/there/t1${close})`;
      expect(replaceThreadLinks(markdown, () => "[There](bottega-thread://v2/there/t1)")).toBe(
        `[x](https://example.com ${open}a${blankLine}[There](bottega-thread://v2/there/t1)${close})`,
      );
    }
  });
});

describe("hosted thread links", () => {
  it("escapes every id character a sentence or path could claim, and reads it back", () => {
    const thread = ref("env.1", "thread:delegated/mcp%3A1.");
    const link = hostedThreadLink(thread);
    expect(link).toBe("http://localhost:3773/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E");
    expect(parseThreadLinkHref(link)).toEqual(thread);
    expect(
      parseThreadLinkHref(
        link.replace("http://localhost:3773", "https://bottega.renaissancemind.ai"),
      ),
    ).toEqual(thread);
    expect(
      parseThreadLinkHref(link.replace("http://localhost:3773", "https://app.t3.codes")),
    ).toEqual(thread);
    expect(hostedThreadLink(thread, "https://preview.bottega.renaissancemind.ai/")).toMatch(
      /^https:\/\/preview\.bottega\.renaissancemind\.ai\/threads\//,
    );
  });

  it("preserves dotted hosted thread identifiers without capturing trailing punctuation", () => {
    expect(parseThreadLinkHref("http://localhost:3773/threads/env.1/task.foo")).toEqual(
      ref("env.1", "task.foo"),
    );
    expect(
      threadLinkRefs(
        "See http://localhost:3773/threads/env.1/task.foo.",
        EnvironmentId.make("local"),
      ),
    ).toEqual([ref("env.1", "task.foo")]);
    expect(
      threadLinkRefs(
        "http://localhost:3773/threads/env.1/task.foo?prompt=go",
        EnvironmentId.make("local"),
      ),
    ).toEqual([]);
  });

  it("reads only a bare thread path on the hosted app", () => {
    for (const prefix of [
      "bottega://threads/",
      "http://127.0.0.1:3773/threads/",
      "https://app.bottega.renaissancemind.ai/threads/",
    ]) {
      expect(parseThreadLinkHref(`${prefix}remote/mcp%3Athread`)).toEqual(
        ref("remote", "mcp:thread"),
      );
      expect(parseThreadLinkHref(`${prefix}remote/t?prompt=go`)).toBeNull();
    }
    expect(parseThreadLinkHref("http://localhost:3773/threads/env-1/thread-1")).toEqual(
      ref("env-1", "thread-1"),
    );
    expect(
      parseThreadLinkHref("http://localhost:3773/threads/env-1/thread-1?prompt=go"),
    ).toBeNull();
    expect(parseThreadLinkHref("http://localhost:3773/threads/env-1/thread-1/extra")).toBeNull();
    expect(parseThreadLinkHref("http://localhost:3773/threads/env-1")).toBeNull();
    expect(parseThreadLinkHref("http://localhost:3773/env-1/thread-1")).toBeNull();
    expect(parseThreadLinkHref("https://evil.test/threads/env-1/thread-1")).toBeNull();
  });

  it("writes a copied link a reader can follow, labeled when it has a title", () => {
    expect(formatHostedThreadLink(ref("e", "t1"), "Fix [ci]")).toBe(
      "[Fix ci](http://localhost:3773/threads/e/t1)",
    );
    expect(formatHostedThreadLink(ref("e", "t1"), " ")).toBe("http://localhost:3773/threads/e/t1");
  });

  it("titles hosted links in every Markdown form and writes them as v2 links", () => {
    const title = titlesIn({ there: { t1: "There" } });
    expect(
      relabelThreadLinks(
        [
          "See http://localhost:3773/threads/there/t1.",
          "[old](http://localhost:3773/threads/there/t1)",
          "<http://localhost:3773/threads/there/t1>",
          "`http://localhost:3773/threads/there/t1`",
          "http://localhost:3773/threads/there/t1?prompt=go",
        ].join("\n"),
        local,
        title,
      ),
    ).toBe(
      [
        "See [There](bottega-thread://v2/there/t1).",
        "[There](bottega-thread://v2/there/t1)",
        "[There](bottega-thread://v2/there/t1)",
        "`http://localhost:3773/threads/there/t1`",
        "http://localhost:3773/threads/there/t1?prompt=go",
      ].join("\n"),
    );
    expect(
      relabelThreadLinks("http://localhost:3773/threads/there/t1", local, () => undefined),
    ).toBe("Thread on another machine");
    expect(threadLinkRefs("Open http://localhost:3773/threads/there/t%3A1", local)).toEqual([
      ref("there", "t:1"),
    ]);
  });

  it("leaves a hosted link that is part of another link as written", () => {
    const hosted = "http://localhost:3773/threads/there/t1";
    const relabeled = "[There](bottega-thread://v2/there/t1)";
    const title = titlesIn({ there: { t1: "There" } });
    for (const [markdown, expected] of [
      [`https://example.com/?next=${hosted}`],
      [`[Example](https://example.com/?next=${hosted})`],
      [`[ ${hosted} ](https://example.com)`],
      [`[${hosted}](<https://example.com/a b> "Title")`],
      [`[${hosted}]( https://example.com "Example")`],
      [`[${hosted}](\n<https://example.com>)`],
      [`[${hosted}]( "two words")`],
      [`[${hosted}](<https://example.com/a\\>b>)`],
      [
        `[${hosted}]( https://example.com/a(b(c))) ${hosted}`,
        `[${hosted}]( https://example.com/a(b(c))) ${relabeled}`,
      ],
      [
        `[${hosted}](https://example.com/a\\(b) ${hosted}`,
        `[${hosted}](https://example.com/a\\(b) ${relabeled}`,
      ],
      [
        `[${hosted}](https://example.com/a(b ${hosted})`,
        `[${relabeled}](https://example.com/a(b ${relabeled})`,
      ],
      [
        `[${hosted}]( https://example.com) ${hosted}`,
        `[${hosted}]( https://example.com) ${relabeled}`,
      ],
      [`[a](https://example.com/x_(y)) ${hosted}`, `[a](https://example.com/x_(y)) ${relabeled}`],
      [`(${hosted}) **${hosted}**`, `(${relabeled}) **${relabeled}**`],
      [`[[[ [old](${hosted})`, `[[[ ${relabeled}`],
      [`\\\\[old](${hosted})`, `\\\\${relabeled}`],
      [`\\\\\\\\[old](${hosted})`, `\\\\\\\\${relabeled}`],
      [`\\[old](${hosted})`, `\\[old](${relabeled})`],
      [`\\[ ${hosted} ](https://example.com)`, `\\[ ${relabeled} ](https://example.com)`],
      ["\\[old](bottega-thread://v2/there/t1) \\<bottega-thread://v2/there/t1>"],
    ] as const) {
      expect(relabelThreadLinks(markdown, local, title)).toBe(expected ?? markdown);
      expect(threadLinkRefs(markdown, local)).toEqual(
        expected === undefined ? [] : [ref("there", "t1")],
      );
    }
  });

  it("rewrites a hosted link after many unclosed website links", () => {
    const openers = "[x](".repeat(50_000);
    expect(replaceThreadLinks(`${openers} <bottega-thread://v2/local/prose>`, () => "linked")).toBe(
      `${openers} linked`,
    );
  });
});
