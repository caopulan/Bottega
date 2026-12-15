import { Transformer } from "@napi-rs/image";
import { readImageDimensions } from "@renaissancemind/shared/imageDimensions";
import { describe, expect, it } from "vite-plus/test";
import { makeOpenClawOperations } from "./operations.ts";

function roster(avatar: () => string) {
  return makeOpenClawOperations(
    async (method) => {
      if (method === "agents.list") {
        return { defaultId: "main", mainKey: "main", agents: [{ id: "main" }] };
      }
      if (method === "agent.identity.get") return { agentId: "main", avatar: avatar() };
      throw new Error("Unexpected gateway request");
    },
    () => [],
  );
}

describe("OpenClaw directory avatars", () => {
  it("bounds a large inline picture on the wire and preserves transparency and the original identity", async () => {
    const pixels = new Uint8Array(256 * 192 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      const x = (i / 4) % 256,
        y = Math.floor(i / 1024);
      pixels.set([(x * y) % 256, x ^ y, (x + y) % 256, x < 48 ? 0 : 255], i);
    }
    const image = await Transformer.fromRgbaPixels(pixels, 256, 192).png();
    const source = "data:image/png;base64," + image.toString("base64");
    expect(source.length).toBeGreaterThan(32 * 1024);
    let current = source;
    const operations = roster(() => current);
    const [agent] = await operations.agents({ avatars: true });
    const small = agent?.avatar;
    if (small?.kind !== "image") throw new Error("Missing directory picture");
    expect(small.url.length).toBeLessThan(32 * 1024);
    expect(small.url.startsWith("data:image/webp;base64,")).toBe(true);
    const thumbnail = Buffer.from(small.url.split(",")[1]!, "base64");
    expect(readImageDimensions(thumbnail)).toMatchObject({ width: 128, height: 96 });
    const decoded = await new Transformer(thumbnail).rawPixels();
    expect(decoded[3]).toBe(0);
    expect(decoded[decoded.length - 1]).toBe(255);
    expect((await operations.agents({ avatars: true }))[0]?.avatar).toBe(small);
    expect(await operations.agentAvatar("main")).toEqual({ kind: "image", url: source });
    current = "✍️";
    expect((await operations.agents({ avatars: true }))[0]?.avatar).toEqual({
      kind: "text",
      text: current,
    });
  });

  it("leaves small, remote, animated and undecodable images alone", async () => {
    for (const url of [
      "https://bot.example.test/avatar.png",
      "data:image/png;base64,iVBORw0KGgo=",
      "data:image/gif;base64," + "A".repeat(40_000),
      "data:image/jpeg;base64," + "A".repeat(40_000),
    ]) {
      const [agent] = await roster(() => url).agents({ avatars: true });
      expect(agent?.avatar).toEqual({ kind: "image", url });
    }
  });
});
