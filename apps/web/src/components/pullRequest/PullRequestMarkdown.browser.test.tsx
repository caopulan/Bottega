import { sourceControlClients } from "@renaissancemind/client-runtime/source-control-clients";
import { type AssetResource, EnvironmentId } from "@renaissancemind/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { PullRequestMarkdown, PullRequestMarkdownContext } from "./PullRequestMarkdown";

const requested = vi.hoisted(() => [] as Array<AssetResource | null>);
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlState: (_environmentId, resource) => {
    requested.push(resource);
    return { _tag: "Loading" };
  },
}));

function setup() {
  requested.length = 0;
}

async function renderBody(
  host: string,
  options: { lineBreaks?: boolean; repository?: string; text?: string } = {},
) {
  const { repository = null, text = "first line\nsecond line", ...props } = options;
  const context = {
    extensions: {},
    lineBreaks: sourceControlClients.get(host).hardLineBreaks ?? false,
    threadRef: null,
    repository,
  };
  return render(
    <PullRequestMarkdownContext value={context}>
      <PullRequestMarkdown
        text={text}
        cwd="/repo"
        environmentId={EnvironmentId.make("local")}
        {...props}
      />
    </PullRequestMarkdownContext>,
  );
}

it.each(["github", "forgejo", "azure-devops"])("%s breaks a single newline", async (host) => {
  await using screen = await renderBody(host);
  await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
  expect(screen.container.querySelectorAll("p br")).toHaveLength(1);
});

it.each(["gitlab", "bitbucket", "gitcafe", "unknown"])(
  "%s joins a single newline",
  async (host) => {
    await using screen = await renderBody(host);
    await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
    expect(screen.container.querySelectorAll("p br")).toHaveLength(0);
  },
);

it("lets text the host did not write opt out of the host's breaks", async () => {
  await using screen = await renderBody("github", { lineBreaks: false });
  await expect.element(screen.getByText(/first line/)).toBeInTheDocument();
  expect(screen.container.querySelectorAll("p br")).toHaveLength(0);
});

it("loads the body's host media in the pull request's repository, not the checkout's", async () => {
  setup();
  const image = "https://github.com/user-attachments/assets/7195f963-51a9-4331-be74-3e06be760422";
  const video = "https://github.com/user-attachments/assets/2f8c1a90-1b2c-4d5e-8f90-abcdef123456";
  await using _screen = await renderBody("github", {
    repository: "enterprise/private",
    text: `Private attachment[^demo]\n\n![shot](${image})\n\n${video}\n\nAnother reference[^demo]\n\n[^demo]: Test recording`,
  });
  await vi.waitFor(() =>
    expect(requested).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cwd: "/repo",
          url: expect.stringContaining("7195f963"),
          repository: "enterprise/private",
        }),
        expect.objectContaining({
          cwd: "/repo",
          url: expect.stringContaining("2f8c1a90"),
          repository: "enterprise/private",
        }),
      ]),
    ),
  );
});

it("follows a split footnote and its backlink within the comment being read", async () => {
  const body = [
    "Read this[^note].",
    "https://github.com/user-attachments/assets/2f8c1a90-1b2c-4d5e-8f90-abcdef123456",
    ...Array.from({ length: 18 }, (_, i) => "Paragraph " + i),
    "[^note]: A note in this comment",
  ].join("\n\n");
  const comment = (name: string) => (
    <section aria-label={name} style={{ height: 120, overflow: "auto" }}>
      <PullRequestMarkdown cwd="/repo" environmentId={EnvironmentId.make("local")} text={body} />
    </section>
  );
  await using screen = await render(
    <>
      {comment("First comment")}
      {comment("Second comment")}
    </>,
  );
  const first = screen.getByRole("region", { name: "First comment" }).element();
  const second = screen.getByRole("region", { name: "Second comment" }).element();
  const citation = second.querySelector<HTMLAnchorElement>("a[data-footnote-ref]")!;
  const backlink = second.querySelector<HTMLAnchorElement>("a[data-footnote-backref]")!;
  await userEvent.click(citation);
  expect(first.scrollTop).toBe(0);
  expect(second.scrollTop).toBeGreaterThan(0);
  await userEvent.click(backlink);
  expect(citation.getBoundingClientRect().top).toBeLessThan(second.getBoundingClientRect().bottom);
  expect(citation.getBoundingClientRect().bottom).toBeGreaterThan(
    second.getBoundingClientRect().top,
  );
});
