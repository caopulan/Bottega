// @effect-diagnostics nodeBuiltinImport:off -- Start a local HTTP server to verify it receives no image requests.
import * as NodeHttp from "node:http";
import { PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES } from "@renaissancemind/contracts";
import { readImageDimensions } from "@renaissancemind/shared/imageDimensions";
import { Transformer } from "@napi-rs/image";
import { describe, expect, it } from "vite-plus/test";
import { makeBotPushAvatarResolver } from "./BotPushAvatar.ts";

const inline = (mime: string, data: Buffer) => ({
  kind: "image" as const,
  url: `data:${mime};base64,${data.toString("base64")}`,
});
const png = (rgb: readonly number[]) =>
  Transformer.fromRgbaPixels(Buffer.from([...rgb, 255]), 1, 1).png();

describe("Bot push avatars", () => {
  it("returns the current picture even when the previous one is in the cache and keeps no old image after removal", async () => {
    const resolve = makeBotPushAvatarResolver();
    const first = inline("image/png", await png([219, 31, 7]));
    const second = inline("image/png", await png([6, 79, 248]));
    const red = await resolve(first);
    const blue = await resolve(second);
    expect(red.kind).toBe("image");
    expect(blue.kind).toBe("image");
    expect(red).not.toEqual(blue);
    expect(await resolve(first)).toBe(red);
    if (blue.kind !== "image") throw new Error("Missing JPEG");
    const buffer = Buffer.from(blue.jpegBase64, "base64");
    expect(buffer.subarray(0, 2)).toEqual(Buffer.from([255, 216]));
    expect(buffer.length).toBeLessThanOrEqual(PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES);
    expect(readImageDimensions(buffer)?.width).toBeLessThanOrEqual(96);
    const pixels = await new Transformer(buffer).rawPixels();
    expect(pixels[2]).toBeGreaterThan(pixels[0]! + 100);
    expect(await resolve(undefined)).toEqual({ kind: "none" });
    expect(await resolve({ kind: "text", text: "🦊" })).toEqual({ kind: "text", text: "🦊" });
  });

  it("fits non-square artwork centered on an opaque tile", async () => {
    const w = 24,
      h = 6;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 255;
      pixels[i + 3] = 255;
    }
    const source = await Transformer.fromRgbaPixels(pixels, w, h).png();
    const avatar = await makeBotPushAvatarResolver()(inline("image/png", source));
    if (avatar.kind !== "image") throw new Error("Missing JPEG");
    const image = new Transformer(Buffer.from(avatar.jpegBase64, "base64"));
    const { width, height } = await image.metadata();
    const data = await image.rawPixels();
    const channels = data.length / (width * height);
    const center = (Math.floor(height / 2) * width + Math.floor(width / 2)) * channels;
    expect(data[1]).toBeGreaterThan(220);
    expect(data[center]).toBeGreaterThan(180);
    expect(data[center + 1]).toBeLessThan(80);
  });

  it("renders self-contained vector artwork and rejects corrupt or excessive input before decoding", async () => {
    const resolve = makeBotPushAvatarResolver();
    const svg = (content: string) =>
      inline(
        "image/svg+xml",
        Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${content}</svg>`),
      );
    expect((await resolve(svg('<circle cx="12" cy="12" r="11" fill="red"/>'))).kind).toBe("image");
    for (const fragment of [
      '<image href="file:///not-an-avatar"/>',
      '<x:image xmlns:x="http://www.w3.org/2000/svg" href="file:///not-an-avatar"/>',
      '<style>@import "https://example.org/other.css";</style>',
      '<rect style="fill:url(https://example.org/art.svg)"/>',
    ])
      expect(await resolve(svg(fragment))).toEqual({ kind: "none" });
    expect(await resolve(inline("image/jpeg", Buffer.from("damaged image")))).toEqual({
      kind: "none",
    });
    const excessive = await png([100, 120, 140]);
    excessive.writeUInt32BE(100_000, 16);
    excessive.writeUInt32BE(100_000, 20);
    expect(await resolve(inline("image/png", excessive))).toEqual({ kind: "none" });
  });

  it("rejects local addresses and URL credentials without contacting the listener", async () => {
    const resolve = makeBotPushAvatarResolver();
    let requests = 0;
    const http = NodeHttp.createServer((_request, response) => {
      requests++;
      response.end();
    });
    await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
    try {
      const address = http.address();
      if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
      for (const host of ["127.0.0.1", "localhost", "user:pass@127.0.0.1"]) {
        const result = await resolve({
          kind: "image",
          url: `http://${host}:${address.port}/avatar.png`,
        });
        expect(result).toEqual({ kind: "none" });
      }
      expect(requests).toBe(0);
    } finally {
      await new Promise<void>((ok, reject) => http.close((e) => (e ? reject(e) : ok())));
    }
  });
});
