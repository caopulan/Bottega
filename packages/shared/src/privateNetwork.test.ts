import { describe, expect, it } from "vite-plus/test";
import { isPrivateRequestUrl } from "./privateNetwork.ts";

describe("private workbench network", () => {
  it("accepts the local server, private networks and the tailnet transport", () => {
    for (const url of [
      "http://127.0.0.1:3789",
      "http://192.168.1.24:3789",
      "ws://100.120.1.24:3789/ws",
      "wss://workbench.example.ts.net/ws",
      "http://[::1]:3789",
    ]) {
      expect(isPrivateRequestUrl(url)).toBe(true);
    }
  });

  it("rejects public services even when a private hostname appears in the URL", () => {
    for (const url of [
      "https://ingest.t3.codes",
      "https://xiaoxin666.cn",
      "https://workbench.example.ts.net.example.org",
      "https://localhost@example.org",
      "https://100.128.0.1",
    ]) {
      expect(isPrivateRequestUrl(url)).toBe(false);
    }
  });
});
