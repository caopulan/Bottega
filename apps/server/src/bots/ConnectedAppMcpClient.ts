import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { BotAppTool, BotRequestError } from "@renaissancemind/contracts";

export type Endpoint = { url: string; token?: string };
const response = Schema.Struct({
  id: Schema.optionalKey(Schema.Unknown),
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.Unknown),
});
const tool = Schema.Struct({
  name: BotAppTool.fields.name,
  description: Schema.optionalKey(Schema.String),
  inputSchema: Schema.Unknown,
  annotations: Schema.optionalKey(
    Schema.Struct({
      readOnlyHint: Schema.optionalKey(Schema.Boolean),
      destructiveHint: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});
const decodeInitialized = Schema.decodeUnknownSync(
  Schema.Struct({ protocolVersion: Schema.String }),
);
const decodeResponse = Schema.decodeUnknownSync(response);
const decodeList = Schema.decodeUnknownSync(
  Schema.Struct({
    tools: Schema.Array(tool),
    nextCursor: Schema.optionalKey(Schema.String),
  }),
);
const maxBytes = 512 * 1024;

export function validateEndpoint(input: string) {
  const url = new URL(input);
  if (
    url.username ||
    url.password ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  )
    throw new Error("Invalid MCP endpoint");
  return url.href;
}

async function readResponse(res: Response, id: number) {
  if (!res.ok) throw new Error("MCP request failed");
  if (!res.body) throw new Error("MCP response missing");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  const sse = res.headers.get("content-type")?.includes("text/event-stream");
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes) throw new Error("MCP response exceeds limit");
      text += decoder.decode(value, { stream: true });
      if (sse) {
        const frames = text.split(/\r?\n\r?\n/);
        text = frames.pop() ?? "";
        for (const frame of frames) {
          const data = frame
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trimStart())
            .join("\n");
          if (!data) continue;
          const message = decodeResponse(JSON.parse(data));
          if (message.id === id) {
            if (message.error !== undefined) throw new Error("MCP method failed");
            return message.result;
          }
        }
      }
    }
    const message = decodeResponse(JSON.parse(text + decoder.decode()));
    if (message.id !== id || message.error !== undefined) throw new Error("MCP method failed");
    return message.result;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function connect<T>(
  endpoint: Endpoint,
  operation: (request: (method: string, params: unknown) => Promise<unknown>) => Promise<T>,
  signal: AbortSignal,
  fetcher: typeof fetch,
): Promise<T> {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  let session: string | null = null;
  let protocol = "2025-06-18";
  let id = 0;
  const headers = () => ({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": protocol,
    ...(endpoint.token ? { authorization: "Bearer " + endpoint.token } : {}),
    ...(session ? { "mcp-session-id": session } : {}),
  });
  const post = async (body: unknown) =>
    fetcher(endpoint.url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
      redirect: "error",
      signal: timeout,
    });
  const handshake = await post({
    jsonrpc: "2.0",
    id: 0,
    method: "initialize",
    params: {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: "t3-bots", version: "1" },
    },
  });
  const initialized = decodeInitialized(await readResponse(handshake, 0));
  protocol = initialized.protocolVersion;
  session = handshake.headers.get("mcp-session-id");
  try {
    const notification = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    if (!notification.ok) throw new Error("MCP initialization failed");
    await notification.body?.cancel();
    return await operation(async (method, params) => {
      const requestId = ++id;
      const res = await post({ jsonrpc: "2.0", id: requestId, method, params });
      return readResponse(res, requestId);
    });
  } finally {
    if (session)
      await fetcher(endpoint.url, {
        method: "DELETE",
        headers: headers(),
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      })
        .then((res) => res.body?.cancel())
        .catch(() => undefined);
  }
}

export const withConnection = <T>(
  endpoint: Endpoint,
  operation: (request: (method: string, params: unknown) => Promise<unknown>) => Promise<T>,
) =>
  Effect.flatMap(FetchHttpClient.Fetch, (fetcher) =>
    Effect.tryPromise({
      try: (signal) => connect(endpoint, operation, signal, fetcher),
      catch: () => new BotRequestError({ reason: "unavailable" }),
    }),
  );

export const listRemoteTools = (request: (method: string, params: unknown) => Promise<unknown>) => {
  return (async () => {
    const tools: (typeof BotAppTool.Type)[] = [];
    let cursor: string | undefined;
    const cursors = new Set<string>();
    do {
      if (cursor) {
        if (cursors.has(cursor) || cursors.size >= 16) throw new Error("Invalid MCP pagination");
        cursors.add(cursor);
      }
      const page = decodeList(await request("tools/list", cursor ? { cursor } : {}));
      for (const t of page.tools) {
        tools.push({
          name: t.name,
          description: (t.description ?? "").slice(0, 1024),
          inputSchema: t.inputSchema,
          readOnly: t.annotations?.readOnlyHint === true && t.annotations.destructiveHint !== true,
        });
      }
      cursor = page.nextCursor;
      if (tools.length > 512 || new TextEncoder().encode(JSON.stringify(tools)).length > maxBytes)
        throw new Error("Too many MCP tools");
    } while (cursor);
    return tools;
  })();
};
