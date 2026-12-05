import { expect, it } from "vite-plus/test";
import {
  dashboardPageUrl,
  dashboardThread,
  ownsDashboardThread,
  readBrowserHandoff,
} from "./dashboard.ts";

it("opens each official page under the configured console base", () => {
  expect(dashboardPageUrl("https://gateway.test/claw", "usage")).toBe(
    "https://gateway.test/claw/usage",
  );
  expect(dashboardPageUrl("https://gateway.test/claw/", "plugins")).toBe(
    "https://gateway.test/claw/settings/plugins",
  );
  expect(dashboardPageUrl("https://gateway.test", "automations")).toBe(
    "https://gateway.test/automations",
  );
});

it("binds a private browser to the T3 session and Gateway", () => {
  const thread = dashboardThread("phone", "gateway");
  expect(ownsDashboardThread(thread, "phone")).toBe(true);
  expect(ownsDashboardThread(thread, "desktop")).toBe(false);
  expect(thread).not.toEqual(dashboardThread("phone", "replacement"));
});

it("passes only the official one-use handoff for the selected Gateway and console", () => {
  const ws = "ws://127.0.0.1:18789",
    base = "http://127.0.0.1:18789/claw/";
  const params = { bootstrapProfile: "owner", bootstrapToken: "one-use", gatewayUrl: ws };
  const output = JSON.stringify({
    url: base + "#token=shared",
    browserUrl: base + "#" + new URLSearchParams(params),
    wsUrl: ws,
  });
  expect(readBrowserHandoff(output, ws + "/", base)).toEqual(params);
  expect(readBrowserHandoff(output, "ws://127.0.0.1:18790", base)).toBeNull();
  expect(readBrowserHandoff(output, ws, base + "another/")).toBeNull();
  expect(readBrowserHandoff(output, ws, "https://other.test/claw/")).toBeNull();
  expect(
    readBrowserHandoff(JSON.stringify({ browserUrl: base + "#token=shared", wsUrl: ws }), ws, base),
  ).toBeNull();
});
