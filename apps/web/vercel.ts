import { matchers, routes, type Transform, type VercelConfig } from "@vercel/config/v1";

const routerUrl = process.env.BOTTEGA_WEB_ROUTER_URL;
const routerHost = routerUrl ? new URL(routerUrl).host : undefined;
const HOSTED_WEB_CHANNEL_COOKIE = "t3code_web_channel";
const latestDomain = process.env.BOTTEGA_WEB_LATEST_DOMAIN;
const nightlyDomain = process.env.BOTTEGA_WEB_NIGHTLY_DOMAIN;
const CLEAN_CHANNEL_QUERY_TRANSFORMS = [
  {
    type: "request.query",
    op: "delete",
    target: { key: "channel" },
  },
] satisfies Transform[];

function channelCookie(channel: "latest" | "nightly"): string {
  return [
    `${HOSTED_WEB_CHANNEL_COOKIE}=${channel}`,
    "Path=/",
    "Max-Age=31536000",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ].join("; ");
}

export const config: VercelConfig = {
  buildCommand:
    'vp run --filter @renaissancemind/web build && node ../../scripts/apply-web-brand-assets.ts --channel "${VITE_HOSTED_APP_CHANNEL:-latest}"',
  git: {
    deploymentEnabled: false,
  },
  installCommand:
    "npm install -g vite-plus && vp install --ignore-scripts --filter '@renaissancemind/scripts...' --filter '@renaissancemind/web...'",
  routes: [
    {
      src: "/__bottega/channel",
      has: [matchers.query("channel", "nightly")],
      transforms: CLEAN_CHANNEL_QUERY_TRANSFORMS,
      headers: {
        Location: "/",
        "Set-Cookie": channelCookie("nightly"),
      },
      status: 302,
    },
    {
      src: "/__bottega/channel",
      transforms: CLEAN_CHANNEL_QUERY_TRANSFORMS,
      headers: {
        Location: "/",
        "Set-Cookie": channelCookie("latest"),
      },
      status: 302,
    },
    ...(routerHost && nightlyDomain
      ? [
          {
            src: "/(.*)",
            has: [matchers.host(routerHost), matchers.cookie(HOSTED_WEB_CHANNEL_COOKIE, "nightly")],
            dest: `https://${nightlyDomain}/$1`,
          },
        ]
      : []),
    ...(routerHost && latestDomain
      ? [{ src: "/(.*)", has: [matchers.host(routerHost)], dest: `https://${latestDomain}/$1` }]
      : []),
  ],
  rewrites: [
    // Apple fetches it without an extension; the .json file is served as application/json.
    routes.rewrite(
      "/.well-known/apple-app-site-association",
      "/.well-known/apple-app-site-association.json",
    ),
    routes.rewrite("/(.*)", "/index.html"),
  ],
};
