// @effect-diagnostics nodeBuiltinImport:off -- The test exercises real HTTP/2 sessions and a local TCP link.
import * as NodeHttp2 from "node:http2";
import * as NodeNet from "node:net";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import { makeNodeHttp2Transport } from "./ApnsClient.ts";

async function localPeer(
  receive: (stream: NodeHttp2.ServerHttp2Stream, headers: NodeHttp2.IncomingHttpHeaders) => void,
) {
  const sessions = new Set<NodeHttp2.ServerHttp2Session>();
  const sockets = new Set<NodeNet.Socket>();
  let pings = 0;
  const server = NodeHttp2.createServer();
  server.on("session", (session) => {
    sessions.add(session);
    session.on("ping", () => {
      pings++;
    });
    session.once("close", () => sessions.delete(session));
  });
  server.on("stream", (stream, headers) => {
    // Reset streams intentionally produce errors on the serving side too.
    stream.on("error", () => {});
    stream.resume();
    receive(stream, headers);
  });
  const listen = (server: NodeNet.Server) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
  await listen(server);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP/2 peer has no TCP port");
  let latest: NodeNet.Socket | undefined;
  let unreachable: NodeNet.Socket | undefined;
  let connections = 0;
  const relay = NodeNet.createServer((client) => {
    connections++;
    latest = client;
    const peer = NodeNet.connect(address.port, "127.0.0.1");
    for (const [from, to] of [
      [client, peer],
      [peer, client],
    ] as const) {
      sockets.add(from);
      from.on("error", () => to.destroy());
      from.once("close", () => {
        sockets.delete(from);
        to.destroy();
      });
      from.on("data", (chunk: Buffer) => {
        if (client !== unreachable) to.write(chunk);
      });
    }
  });
  await listen(relay);
  const relayed = relay.address();
  if (!relayed || typeof relayed === "string") throw new Error("TCP relay has no port");
  const authority = `http://127.0.0.1:${relayed.port}`;
  return {
    request: (path: string) => ({
      authority,
      path,
      headers: { "apns-id": "fedcd333-0552-4be7-99cb-21709c0d8d6a" },
      body: Buffer.from("{}"),
    }),
    dropCurrentLink() {
      unreachable = latest;
    },
    get pings() {
      return pings;
    },
    get connections() {
      return connections;
    },
    async [Symbol.asyncDispose]() {
      for (const session of sessions) session.destroy();
      for (const socket of sockets) socket.destroy();
      await Promise.all(
        [relay, server].map(
          (listener) => new Promise<void>((resolve) => listener.close(() => resolve())),
        ),
      );
    },
  };
}

const fixture = (
  receive: Parameters<typeof localPeer>[0],
  options?: Parameters<typeof makeNodeHttp2Transport>[0],
) =>
  Effect.gen(function* () {
    const peer = yield* Effect.acquireDisposable(Effect.promise(() => localPeer(receive)));
    const transport = makeNodeHttp2Transport(options);
    yield* Effect.addFinalizer(() => transport.close);
    return { peer, send: (path: string) => transport.request(peer.request(path), "sandbox") };
  });

describe("APNs HTTP/2 transport", () => {
  it.effect(
    "sends successive healthy requests on a single connection without a probe round trip",
    () =>
      Effect.gen(function* () {
        const { peer, send } = yield* fixture((stream) => {
          stream.respond({ ":status": 200 });
          stream.end();
        });
        expect((yield* send("/first")).status).toBe(200);
        expect((yield* send("/second")).status).toBe(200);
        expect(peer.pings).toBe(0);
        expect(peer.connections).toBe(1);
      }).pipe(Effect.scoped),
  );

  it.effect("preserves a throttling response and its HTTP-date retry deadline without replay", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(1000);
      let posts = 0;
      const { send } = yield* fixture((stream) => {
        posts++;
        stream.respond({ ":status": 429, "retry-after": "Thu, 01 Jan 1970 00:00:46 GMT" });
        stream.end('{"reason":"TooManyRequests"}');
      });
      const response = yield* send("/throttled");
      expect(response).toMatchObject({
        status: 429,
        retryAfterSeconds: 45,
        bodyText: '{"reason":"TooManyRequests"}',
      });
      expect(posts).toBe(1);
    }).pipe(Effect.scoped),
  );

  it.effect("replaces a half-open idle link before posting its next notification", () =>
    Effect.gen(function* () {
      const handled: string[] = [];
      const { peer, send } = yield* fixture(
        (stream, headers) => {
          handled.push(String(headers[":path"]));
          stream.respond({ ":status": 200 });
          stream.end();
        },
        { idleProbeAfterMs: 0, idleProbeTimeoutMs: 30 },
      );
      yield* send("/warm");
      peer.dropCurrentLink();
      expect((yield* send("/notification")).status).toBe(200);
      expect(peer.connections).toBe(2);
      expect(handled).toEqual(["/warm", "/notification"]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "drains acknowledged streams on GOAWAY and resends only the refused stream on a fresh session",
    () =>
      Effect.gen(function* () {
        const held = Promise.withResolvers<NodeHttp2.ServerHttp2Stream>();
        const ids: Array<string | string[] | undefined> = [];
        const { peer, send } = yield* fixture((stream, headers) => {
          if (headers[":path"] === "/held") {
            held.resolve(stream);
            return;
          }
          ids.push(headers["apns-id"]);
          if (ids.length === 1) {
            void held.promise.then((first) => {
              stream.session?.goaway(NodeHttp2.constants.NGHTTP2_NO_ERROR, first.id);
              stream.close(NodeHttp2.constants.NGHTTP2_REFUSED_STREAM);
            });
          } else {
            stream.respond({ ":status": 200 });
            stream.end();
            void held.promise.then((first) => {
              first.respond({ ":status": 200 });
              first.end();
            });
          }
        });
        const first = yield* send("/held").pipe(Effect.forkScoped);
        yield* Effect.promise(() => held.promise);
        expect((yield* send("/refused")).status).toBe(200);
        expect((yield* Fiber.join(first)).status).toBe(200);
        expect(ids).toEqual([
          peer.request("/refused").headers["apns-id"],
          peer.request("/refused").headers["apns-id"],
        ]);
        expect(peer.connections).toBe(2);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "does not immediately replay a POST when the connection is lost without a definitive response",
    () =>
      Effect.gen(function* () {
        let posts = 0;
        const { send } = yield* fixture((stream) => {
          posts++;
          stream.session?.destroy();
        });
        const err = yield* Effect.flip(send("/sent"));
        expect(err.reason).toBe("connection_failed");
        expect(posts).toBe(1);
      }).pipe(Effect.scoped),
  );

  it.effect("returns at success headers even if END_STREAM has not arrived", () =>
    Effect.gen(function* () {
      const accepted = Promise.withResolvers<NodeHttp2.ServerHttp2Stream>();
      const { send } = yield* fixture((stream) => {
        stream.respond({ ":status": 200 });
        accepted.resolve(stream);
      });
      expect((yield* send("/accepted")).status).toBe(200);
      (yield* Effect.promise(() => accepted.promise)).end();
    }).pipe(Effect.scoped),
  );
});
