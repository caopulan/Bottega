import { describe, expect, it } from "vite-plus/test";

import {
  isSecureRelayUrl,
  normalizeSecureRelayUrl,
  normalizeSelfHostedRelayUrl,
} from "./relayUrl.ts";

describe("normalizeSecureRelayUrl", () => {
  it("normalizes secure relay origins", () => {
    expect(normalizeSecureRelayUrl(" https://relay.example.test/// ")).toBe(
      "https://relay.example.test",
    );
    expect(normalizeSecureRelayUrl("https://relay.example.test:8443/")).toBe(
      "https://relay.example.test:8443",
    );
  });

  it.each([
    "http://relay.example.test",
    "https://user:password@relay.example.test",
    "https://relay.example.test/path",
  ])("rejects unsafe relay URL %s", (value) => {
    expect(normalizeSecureRelayUrl(value)).toBeNull();
    expect(isSecureRelayUrl(value)).toBe(false);
  });
});

describe("normalizeSelfHostedRelayUrl", () => {
  it("accepts an independent relay and rejects the upstream service", () => {
    expect(normalizeSelfHostedRelayUrl("https://relay.example.org/")).toBe(
      "https://relay.example.org",
    );
    expect(normalizeSelfHostedRelayUrl("https://relay.t3.codes")).toBeNull();
  });
});
