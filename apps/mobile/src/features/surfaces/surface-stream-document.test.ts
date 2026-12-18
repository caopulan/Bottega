import { describe, expect, it } from "vite-plus/test";

import {
  surfaceStreamBaseUrl,
  surfaceStreamDocument,
  surfaceStreamMessage,
} from "./surface-stream-document";

describe("native surface stream document", () => {
  it("escapes embedded configuration tags and derives platform base URLs", () => {
    const html = surfaceStreamDocument(
      JSON.stringify({ sessionId: '</script><script>alert("xss")</script>' }),
    );
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(surfaceStreamBaseUrl("ios", "http://192.168.1.10:3773/api/surfaces")).toBe("file:///");
    expect(surfaceStreamBaseUrl("android", "http://192.168.1.10:3773/api/surfaces")).toBe(
      "http://192.168.1.10:3773/",
    );
  });

  it("parses valid WebView bridge messages and ignores malformed payloads", () => {
    expect(surfaceStreamMessage('{"type":"unauthorized"}')).toEqual({ type: "unauthorized" });
    expect(surfaceStreamMessage('{"type":"haptic"}')).toEqual({ type: "haptic" });
    expect(surfaceStreamMessage('{"type":"input","connected":true}')).toEqual({
      type: "input",
      connected: true,
    });
    expect(surfaceStreamMessage('{"type":"status","status":"streaming"}')).toEqual({
      type: "status",
      status: "streaming",
      detail: undefined,
    });
    expect(surfaceStreamMessage('{"type":"disconnected","detail":"Stream disconnected."}')).toEqual(
      {
        type: "disconnected",
        detail: "Stream disconnected.",
      },
    );
    expect(surfaceStreamMessage('{"type":"status","status":"unknown"}')).toBeNull();
    expect(surfaceStreamMessage("not-json")).toBeNull();
  });
});
