import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../lib/site";
import { absoluteUrl, SITE_TAGLINE } from "../lib/seo";

// https://llmstxt.org: a plain index that tells AI agents which domain and links are official.
export const GET: APIRoute = () => {
  const body = `# Bottega

> ${SITE_TAGLINE}. Bottega is an independent RenaissanceMind project and an unofficial fork of T3 Code. It is not affiliated with or endorsed by T3 Tools, Inc.

- [Source code](${GITHUB_REPOSITORY_URL})
- [Releases](${GITHUB_REPOSITORY_URL}/releases)

## Policies

- [Security policy](${absoluteUrl("/security-policy")})
- [Privacy policy](${absoluteUrl("/privacy-policy")})
- [Terms of service](${absoluteUrl("/terms-of-service")})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
