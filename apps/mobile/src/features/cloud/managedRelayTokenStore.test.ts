import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

const secureStore = vi.hoisted(() => new Map<string, string>());

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn((key: string) => Promise.resolve(secureStore.get(key) ?? null)),
  setItemAsync: vi.fn((key: string, value: string) => {
    secureStore.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: vi.fn((key: string) => {
    secureStore.delete(key);
    return Promise.resolve();
  }),
}));

import { managedRelayAccessTokenStore } from "./managedRelayTokenStore";

it.effect("falls back to an empty cache when persisted data is invalid", () =>
  Effect.gen(function* () {
    secureStore.clear();
    secureStore.set("bottega.cloud.relay-access-tokens", "not-json");

    expect(yield* managedRelayAccessTokenStore.load).toEqual([]);
  }),
);

it.effect("migrates legacy t3code relay tokens to the bottega key", () =>
  Effect.gen(function* () {
    secureStore.clear();
    const entry = {
      accountId: "acct-1",
      clientId: "t3-mobile" as const,
      relayUrl: "https://relay.example.test",
      thumbprint: "thumb-1",
      scopes: ["environment:connect" as const],
      accessToken: "token-1",
      expiresAtMillis: 1234567890,
    };
    secureStore.set(
      "t3code.cloud.relay-access-tokens",
      JSON.stringify({ version: 1, entries: [entry] }),
    );

    expect(yield* managedRelayAccessTokenStore.load).toEqual([entry]);
    expect(secureStore.has("bottega.cloud.relay-access-tokens")).toBe(true);
    expect(secureStore.has("t3code.cloud.relay-access-tokens")).toBe(false);
  }),
);
