import { describe, expect, it } from "vite-plus/test";
import { isT3ServiceUrl } from "./t3ServiceUrls.ts";

describe("T3 service URLs", () => {
  it("accepts the local server, private networks and the tailnet transport", () => {
    for (const url of [
      "http://127.0.0.1:3789",
      "http://192.168.1.24:3789",
      "ws://100.120.1.24:3789/ws",
      "wss://workbench.example.ts.net/ws",
      "http://[::1]:3789",
    ]) {
      expect(isT3ServiceUrl(url)).toBe(false);
    }
  });

  it("accepts provider endpoints and other public services", () => {
    for (const url of [
      "https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary",
      "https://oauth2.googleapis.com/token",
      "https://api.github.com/repos/caopulan/t3-chunqiu/releases",
      "wss://environment.example.org/ws",
      "https://t3.codes.example.org/",
      "https://t3.codes@example.org/",
      "https://github.com/pingdotgg/t3code/issues",
    ]) {
      expect(isT3ServiceUrl(url)).toBe(false);
    }
  });

  it("rejects T3 services and upstream catalog and release endpoints", () => {
    for (const url of [
      "https://ingest.t3.codes",
      "https://T3.CODES./download",
      "wss://relay.t3.codes/ws",
      "https://pocket-pi.t3.sh/",
      "https://t3.chat/settings/subscription",
      "https://api.github.com/repos/pingdotgg/t3code/releases?per_page=30",
      "https://github.com/pingdotgg/t3code/releases.atom",
      "https://github.com/pingdotgg/t3code/releases/download/v0.1.12/latest-mac.yml",
      "https://raw.githubusercontent.com/pingdotgg/t3code/main/apps/server/src/provider/model-manifest.json",
    ]) {
      expect(isT3ServiceUrl(url)).toBe(true);
    }
  });
});
