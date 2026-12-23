import { describe, expect, it } from "@effect/vitest";
import {
  canRequestGatewayMethod,
  createBinding,
  isLocalHostGateway,
  mapGatewayError,
} from "./gateway.ts";

describe("OpenClaw Gateway bindings", () => {
  it("keeps the device during a local credential update and isolates another endpoint", () => {
    const connect = {
      kind: "connect",
      url: "ws://127.0.0.1:18789",
      auth: "token",
      credential: "disposable",
    } as const;
    const original = createBinding(connect, null);
    const rotated = createBinding({ ...connect, credential: "replacement" }, original);
    const other = createBinding(
      { kind: "connect", url: "wss://another.example", auth: "token" },
      rotated,
    );
    expect(rotated.id).toBe(original.id);
    expect(rotated.identity.deviceId).toBe(original.identity.deviceId);
    expect(other.credential).toBeNull();
    expect(other.id).not.toBe(original.id);
    expect(other.identity.deviceId).not.toBe(original.identity.deviceId);
  });
  it.each([
    "ws://remote.example",
    "https://remote.example",
    "wss://user:pass@remote.example",
    "wss://remote.example/?secret=value",
    "wss://remote.example/#token",
  ])("rejects invalid Gateway address %s", (url) => {
    expect(() => createBinding({ kind: "connect", url, auth: "token" }, null)).toThrow();
  });
  it("preserves interrupted Gateway requests as disconnected for reconnect recovery", () => {
    expect(mapGatewayError(new Error("gateway closed (1006): ")).reason).toBe("disconnected");
  });
  it("lets a later-loaded collaboration plugin be probed without reconnecting", () => {
    const initialHello = new Set(["agents.list", "chat.send"]);
    expect(canRequestGatewayMethod(initialHello, "bottega.collaboration.status")).toBe(true);
    expect(canRequestGatewayMethod(initialHello, "bottega.collaboration.discuss")).toBe(true);
    expect(canRequestGatewayMethod(initialHello, "bottega.collaboration.chat")).toBe(true);
    expect(canRequestGatewayMethod(initialHello, "sessions.usage")).toBe(true);
    expect(canRequestGatewayMethod(initialHello, "agents.list")).toBe(true);
    expect(canRequestGatewayMethod(initialHello, "unknown.plugin.method")).toBe(false);
    expect(mapGatewayError(new Error("unknown method: bottega.collaboration.status")).reason).toBe(
      "unsupported",
    );
    expect(
      mapGatewayError(new Error("Enable the T3 collaboration channel in OpenClaw.")).reason,
    ).toBe("unsupported");
    expect(
      mapGatewayError(new Error("Enable the Bottega Collaboration channel in OpenClaw.")).reason,
    ).toBe("unsupported");
  });
  it("recognizes local Gateways across loopback, mDNS, and Tailscale hostnames without matching other machines", () => {
    expect(isLocalHostGateway("ws://127.0.0.1:18789", "workstation")).toBe(true);
    expect(isLocalHostGateway("ws://localhost:18789", "workstation")).toBe(true);
    expect(isLocalHostGateway("wss://workstation.local:18789", "workstation.local")).toBe(true);
    expect(
      isLocalHostGateway(
        "wss://workstation.tailnet.ts.net",
        "workstation.local",
        "workstation.tailnet.ts.net.",
      ),
    ).toBe(true);
    expect(
      isLocalHostGateway(
        "wss://workstation.other.ts.net",
        "workstation.local",
        "workstation.tailnet.ts.net",
      ),
    ).toBe(false);
    expect(isLocalHostGateway("wss://workstation.example.org", "workstation.local")).toBe(false);
    expect(isLocalHostGateway("wss://other-host.tailnet.ts.net", "workstation.local")).toBe(false);
  });
});
