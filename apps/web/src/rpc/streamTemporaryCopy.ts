// Bounded POST bodies work over HTTP/1.1, including on a desktop's loopback connection.
export async function streamTemporaryCopy(
  body: ReadableStream<Uint8Array>,
  sizeBytes: number,
  send: (part: { offset: number; part: "more" | "final"; bytes: Uint8Array }) => Promise<void>,
) {
  const reader = body.getReader();
  const buffer = new Uint8Array(1024 * 1024);
  let buffered = 0;
  let offset = 0;
  const flush = async (part: "more" | "final") => {
    await send({ offset, part, bytes: buffer.subarray(0, buffered) });
    offset += buffered;
    buffered = 0;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + buffered + value.length > sizeBytes)
        throw new Error("The source file grew during transfer.");
      for (let start = 0; start < value.length;) {
        const chunk = value.subarray(start, start + buffer.length - buffered);
        buffer.set(chunk, buffered);
        start += chunk.length;
        buffered += chunk.length;
        if (buffered === buffer.length) await flush("more");
      }
    }
    if (offset + buffered !== sizeBytes) throw new Error("The source file shrank during transfer.");
    await flush("final");
  } finally {
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}
