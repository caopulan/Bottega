import { describe, expect, it } from "@effect/vitest";
import { createBinding, mapGatewayError } from "./gateway.ts";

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
});
