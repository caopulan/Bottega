import type { EnvironmentCloudLinkStateResult } from "@renaissancemind/contracts";
import { describe, expect, it } from "vite-plus/test";

import { afterFailedCheck, resolveDirectMcpGate, resolveMcpGate } from "./mcpGate";

const reachable = {
  status: "reachable",
  checkedAt: "2026-11-08T00:00:00.000Z",
  readyConnections: 4,
  protocol: "quic",
} as const;

const tunnel: EnvironmentCloudLinkStateResult = {
  linked: true,
  cloudUserId: "user_1",
  relayUrl: "https://relay.example.test",
  relayIssuer: "https://relay.example.test",
  managedTunnelActive: true,
  publishAgentActivity: true,
  tunnelHostname: "prod-a1.relay.bottega.renaissancemind.ai",
};

const savedTunnel = {
  httpBaseUrl: "https://prod-b2.relay.bottega.renaissancemind.ai",
  wsBaseUrl: "wss://prod-b2.relay.bottega.renaissancemind.ai",
  providerKind: "cloudflare_tunnel",
} as const;

const open = {
  signedIn: true,
  connected: true,
  approvalCodes: true,
  canReadRelay: true,
  linkState: tunnel,
  linkStateError: null,
  thisMachine: true,
  relay: { status: "listed", endpoint: undefined },
  reachability: reachable,
} satisfies Parameters<typeof resolveMcpGate>[0];

const saved = {
  ...open,
  thisMachine: false,
  relay: { status: "listed", endpoint: savedTunnel },
} satisfies Parameters<typeof resolveMcpGate>[0];

describe("direct MCP setup", () => {
  const loopback = "http://127.0.0.1:3773";
  const ready = {
    connected: true,
    approvalCodes: true,
    routeUrls: [loopback],
    allowLoopback: true,
  };

  it("offers the Tailscale HTTPS route instead of the desktop's loopback connection", () => {
    expect(
      resolveDirectMcpGate({
        ...ready,
        routeUrls: [loopback, "http://100.64.0.2:3773", "https://t3.example.ts.net:8444/"],
      }),
    ).toEqual({ kind: "open", mcpUrl: "https://t3.example.ts.net:8444/mcp" });
  });

  it("allows loopback for this machine but requires HTTPS on another host", () => {
    expect(resolveDirectMcpGate(ready)).toEqual({ kind: "open", mcpUrl: `${loopback}/mcp` });
    expect(
      resolveDirectMcpGate({
        ...ready,
        allowLoopback: false,
        routeUrls: [loopback, "http://100.64.0.2:3773", "https://user:key@t3.example.ts.net/"],
      }),
    ).toEqual({ kind: "no-secure-route" });
  });

  it("requires a connected environment that can issue approval codes", () => {
    expect(resolveDirectMcpGate({ ...ready, connected: false }).kind).toBe("disconnected");
    expect(resolveDirectMcpGate({ ...ready, approvalCodes: undefined }).kind).toBe("checking");
    expect(resolveDirectMcpGate({ ...ready, approvalCodes: false }).kind).toBe("update");
  });
});

describe("resolveMcpGate", () => {
  it("opens on a fresh reachable check, at the tunnel's MCP URL", () => {
    expect(resolveMcpGate(open)).toEqual({
      kind: "open",
      mcpUrl: "https://prod-a1.relay.bottega.renaissancemind.ai/mcp",
    });
    // A saved machine's address comes from Bottega Connect, not from what it reports itself.
    expect(resolveMcpGate(saved)).toEqual({
      kind: "open",
      mcpUrl: "https://prod-b2.relay.bottega.renaissancemind.ai/mcp",
    });
    // A disconnected saved machine follows Bottega Connect's list. Offline or an unreadable list keeps
    // a retry; only a list showing nothing wrong asks to reconnect.
    const away = { ...saved, connected: false };
    const listed = (
      availability: "checking" | "online" | "offline" | "error",
      providerKind: "cloudflare_tunnel" | "manual" = "cloudflare_tunnel",
    ) => ({
      ...away,
      relay: {
        status: "listed",
        endpoint: { ...savedTunnel, providerKind },
        availability,
      } as const,
    });
    expect(resolveMcpGate(listed("checking")).kind).toBe("checking");
    expect(resolveMcpGate(listed("offline"))).toEqual({ kind: "disconnected", relay: "offline" });
    expect(resolveMcpGate(listed("error"))).toEqual({ kind: "disconnected", relay: "failed" });
    // Bottega Connect refuses to check a publish-only link, so that failure says nothing.
    expect(resolveMcpGate(listed("error", "manual"))).toEqual({
      kind: "disconnected",
      relay: null,
    });
    expect(resolveMcpGate({ ...away, relay: { status: "failed" } })).toEqual({
      kind: "disconnected",
      relay: "failed",
    });
    expect(resolveMcpGate(listed("online"))).toEqual({ kind: "disconnected", relay: null });
    // This machine's probe outranks a stale publish-only record in that list.
    expect(
      resolveMcpGate({
        ...open,
        relay: { status: "listed", endpoint: { ...savedTunnel, providerKind: "manual" } },
      }).kind,
    ).toBe("open");
  });

  it.each([
    ["no Bottega Connect sign-in", { ...open, signedIn: false }, "sign-in"],
    ["no permission to read Bottega Connect", { ...open, canReadRelay: false }, "no-relay-read"],
    ["a server without approval codes", { ...open, approvalCodes: false }, "update"],
    ["no tunnel", { ...open, linkState: { ...tunnel, managedTunnelActive: false } }, "turn-on"],
    ["a removed link", { ...open, linkState: { ...tunnel, linkRevoked: true } }, "turn-on"],
    [
      "a publish-only link's local address",
      {
        ...saved,
        relay: {
          status: "listed",
          endpoint: {
            ...savedTunnel,
            httpBaseUrl: "http://127.0.0.1:3773",
            providerKind: "manual",
          },
        },
      },
      "turn-on",
    ],
    [
      "a saved machine Bottega Connect does not list",
      { ...saved, relay: { status: "listed", endpoint: undefined } },
      "turn-on",
    ],
    [
      "Bottega Connect's list still loading",
      { ...saved, relay: { status: "loading" } },
      "checking",
    ],
    [
      "a disconnected saved machine while Bottega Connect's list refreshes",
      { ...saved, connected: false, relay: { status: "loading" } },
      "checking",
    ],
    [
      "no tunnel, before Bottega Connect's list loads",
      {
        ...saved,
        linkState: { ...tunnel, managedTunnelActive: false },
        relay: { status: "loading" },
      },
      "turn-on",
    ],
    ["the check still running", { ...open, reachability: "checking" }, "checking"],
    [
      "an offline tunnel",
      {
        ...open,
        reachability: {
          status: "unreachable",
          checkedAt: "2026-11-08T00:00:00.000Z",
          cause: "no_connector",
          reason: "Cloudflare has no live connection from this machine for the tunnel.",
          hint: null,
          fix: "Restart Bottega.",
        },
      },
      "offline",
    ],
    ["a failed check", { ...open, reachability: null }, "offline"],
    [
      "no tunnel address yet",
      { ...open, linkState: { ...tunnel, tunnelHostname: undefined } },
      "offline",
    ],
    [
      "a hostname that is not a plain DNS name",
      { ...open, linkState: { ...tunnel, tunnelHostname: "a.com;touch$IFS/tmp/x" } },
      "offline",
    ],
  ] as const)("stays closed with %s", (_, input, kind) => {
    expect(resolveMcpGate(input).kind).toBe(kind);
  });
});

describe("afterFailedCheck", () => {
  const at = (checkedAt: string) => ({ ...tunnel, reachability: { ...reachable, checkedAt } });
  const older = at("2026-11-08T00:00:00.000Z");
  const newer = at("2026-11-08T00:01:00.000Z");

  it.each([
    [
      "a check the server finished anyway",
      older,
      newer,
      { result: newer.reachability, since: newer.reachability.checkedAt },
    ],
    ["no newer check", newer, newer, { result: null, since: newer.reachability.checkedAt }],
    [
      "nothing known before, so the read is only a baseline",
      null,
      newer,
      { result: null, since: newer.reachability.checkedAt },
    ],
    [
      "no read after, so the old result is the baseline",
      older,
      null,
      { result: null, since: older.reachability.checkedAt },
    ],
    ["nothing read at all, so only a retry counts", null, null, { result: null, since: null }],
    [
      "a first server check",
      tunnel,
      newer,
      { result: newer.reachability, since: newer.reachability.checkedAt },
    ],
    ["no server check yet, so any later one counts", tunnel, null, { result: null, since: "" }],
  ] as const)("with %s", (_, prior, latest, expected) => {
    expect(afterFailedCheck(prior, latest)).toEqual(expected);
  });
});
