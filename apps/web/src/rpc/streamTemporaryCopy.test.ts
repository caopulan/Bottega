import { expect, it } from "vite-plus/test";
import { streamTemporaryCopy } from "./streamTemporaryCopy";

function streamOf(...chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const bytes of chunks) controller.enqueue(bytes);
      controller.close();
    },
  });
}

it("forwards byte-exact bounded HTTP bodies across arbitrary download chunk boundaries", async () => {
  const mib = 1024 * 1024;
  const original = Uint8Array.from({ length: 2 * mib + 5 }, (_, i) => i % 251);
  const copied = new Uint8Array(original.length);
  const chunks: Array<[number, string, number]> = [];
  await streamTemporaryCopy(
    streamOf(original.subarray(0, 37), original.subarray(37)),
    original.length,
    async ({ offset, part, bytes }) => {
      copied.set(bytes, offset);
      chunks.push([offset, part, bytes.length]);
    },
  );
  expect(chunks).toEqual([
    [0, "more", mib],
    [mib, "more", mib],
    [2 * mib, "final", 5],
  ]);
  expect(copied.every((byte, index) => byte === original[index])).toBe(true);
});

it("finishes empty files and refuses a download whose length changes", async () => {
  const parts: string[] = [];
  const receive = async ({ part }: { part: string }) => {
    parts.push(part);
  };
  await streamTemporaryCopy(streamOf(), 0, receive);
  expect(parts).toEqual(["final"]);
  for (const declared of [2, 4])
    await expect(
      streamTemporaryCopy(streamOf(new Uint8Array(3)), declared, receive),
    ).rejects.toThrow(/source file/u);
  expect(parts).toEqual(["final"]);
});
