import { TokenFlowError } from "@renaissancemind/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";

export const isTokenFlowError = Schema.is(TokenFlowError);
const packageSpec = "@renaissancemind/tokenflow@0.2.102";
export const defaultServer = "https://tokenflow.renaissancemind.ai";
const State = Schema.Struct({
  config: Schema.NullOr(
    Schema.Struct({
      deviceId: Schema.optionalKey(Schema.String),
      deviceName: Schema.optionalKey(Schema.String),
      deviceToken: Schema.optionalKey(Schema.String),
      apiToken: Schema.optionalKey(Schema.String),
      serverUrl: Schema.optionalKey(Schema.String),
      autoSyncPaused: Schema.optionalKey(Schema.Boolean),
      lastSyncAt: Schema.optionalKey(Schema.String),
    }),
  ),
  summary: Schema.NullOr(Schema.Struct({ scannedAt: Schema.String })),
  background: Schema.NullOr(
    Schema.Struct({
      checkedAt: Schema.String,
      error: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});
export type State = typeof State.Type;
type Installation = { managed: boolean; compatible: boolean; version: string | null };
type Action =
  | "state"
  | "scan"
  | "sync"
  | "configure"
  | "authorize"
  | "logout"
  | "dashboard"
  | "session-usage"
  | "bot-usage";

export class TokenFlowCli extends Context.Service<
  TokenFlowCli,
  {
    readonly installation: Effect.Effect<Installation, TokenFlowError>;
    readonly install: Effect.Effect<void, TokenFlowError>;
    readonly uninstall: Effect.Effect<void, TokenFlowError>;
    readonly state: Effect.Effect<State, TokenFlowError>;
    readonly invalidate: Effect.Effect<void>;
    readonly invoke: (
      action: Action,
      params?: Record<string, unknown>,
    ) => Effect.Effect<unknown, TokenFlowError>;
    readonly request: (
      server: string,
      endpoint: string,
      options: { bearer?: string; body?: Record<string, string | readonly string[]> },
    ) => Effect.Effect<unknown, TokenFlowError>;
  }
>()("bottega/usage/TokenFlowCli") {}

const encodeRequest = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeReply = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.Literal("result"),
      result: Schema.Unknown,
      error: Schema.optionalKey(Schema.String),
    }),
  ),
);

export function tokenFlowServer(state: State) {
  const value = state.config?.serverUrl ?? defaultServer;
  const url = URL.parse(value);
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
  )
    return null;
  return url.href.replace(/\/+$/, "");
}

const make = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const http = yield* HttpClient.HttpClient;
  const prefix = path.join(stateDir, "token-flow-cli");
  const entry = path.join(
    prefix,
    "node_modules",
    "@renaissancemind",
    "tokenflow",
    "dist",
    "cli.js",
  );
  const command = (managed: boolean, arg: string) =>
    managed ? { command: "node", args: [entry, arg] } : { command: "tokenflow", args: [arg] };

  const discover = Effect.gen(function* () {
    const managed = yield* fs
      .exists(entry)
      .pipe(Effect.mapError(() => new TokenFlowError({ stage: "cli" })));
    const version = yield* runner
      .run({
        ...command(managed, "--version"),
        cwd: stateDir,
        timeout: "8 seconds",
        maxOutputBytes: 1024,
      })
      .pipe(
        Effect.map((result) =>
          result.code === 0 && /^\d+\.\d+\.\d+$/.test(result.stdout.trim())
            ? result.stdout.trim()
            : null,
        ),
        Effect.orElseSucceed(() => null),
      );
    const [major, minor, patch] = (version ?? "").split(".").map(Number);
    // 0.2.97 provides both desktop protocol 2 and session usage 2.
    const compatible = major === 0 && (minor === 2 ? (patch ?? 0) >= 97 : (minor ?? 0) > 2);
    return { managed, version, compatible };
  });
  const [installation, forgetInstallation] = yield* Effect.cachedInvalidateWithTTL(
    discover,
    "1 minute",
  );
  const invoke = Effect.fn("TokenFlowCli.invoke")(function* (
    action: Action,
    params: Record<string, unknown> = {},
  ) {
    const cli = yield* installation;
    if (!cli.compatible) return yield* new TokenFlowError({ stage: "cli" });
    const result = yield* runner
      .run({
        ...command(cli.managed, "desktop-service"),
        cwd: stateDir,
        stdin:
          (yield* encodeRequest({ action, params }).pipe(
            Effect.mapError(() => new TokenFlowError({ stage: "cli" })),
          )) + "\n",
        timeout: action === "sync" || action === "scan" ? "15 minutes" : "2 minutes",
        maxOutputBytes: 32 * 1024 * 1024,
      })
      .pipe(Effect.mapError(() => new TokenFlowError({ stage: "cli" })));
    if (result.code !== 0) return yield* new TokenFlowError({ stage: "cli" });
    // Progress records precede the single final result. State and errors may contain credentials.
    const output = result.stdout.trimEnd();
    const reply = yield* decodeReply(output.slice(output.lastIndexOf("\n") + 1)).pipe(
      Effect.mapError(() => new TokenFlowError({ stage: "cli" })),
    );
    if (reply.error) return yield* new TokenFlowError({ stage: "cli" });
    return reply.result;
  });
  const [state, invalidate] = yield* Effect.cachedInvalidateWithTTL(
    invoke("state").pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(State)),
      Effect.mapError(() => new TokenFlowError({ stage: "cli" })),
    ),
    "10 seconds",
  );
  const install = Effect.gen(function* () {
    yield* fs.makeDirectory(prefix, { recursive: true });
    const result = yield* runner.run({
      command: "npm",
      args: [
        "install",
        "--prefix",
        prefix,
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--no-save",
        packageSpec,
      ],
      cwd: prefix,
      timeout: "3 minutes",
    });
    if (result.code !== 0) return yield* new TokenFlowError({ stage: "install" });
    yield* forgetInstallation;
    if (!(yield* installation).compatible) return yield* new TokenFlowError({ stage: "install" });
  }).pipe(
    Effect.mapError(() => new TokenFlowError({ stage: "install" })),
    Effect.ensuring(invalidate),
  );
  const uninstall = fs.remove(prefix, { recursive: true, force: true }).pipe(
    Effect.mapError(() => new TokenFlowError({ stage: "settings" })),
    Effect.ensuring(Effect.andThen(forgetInstallation, invalidate)),
  );
  const request = Effect.fn("TokenFlowCli.request")(function* (
    server: string,
    endpoint: string,
    options: { bearer?: string; body?: Record<string, string | readonly string[]> },
  ) {
    const url = server + endpoint;
    const req = options.body
      ? HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(options.body))
      : HttpClientRequest.get(url);
    const response = http.execute(
      options.bearer
        ? HttpClientRequest.setHeader(req, "Authorization", "Bearer " + options.bearer)
        : req,
    );
    return yield* Effect.gen(function* () {
      const r = yield* response;
      if (r.status === 401 || r.status === 403)
        return yield* new TokenFlowError({ stage: "account" });
      if (r.status < 200 || r.status >= 300) return yield* new TokenFlowError({ stage: "report" });
      return yield* r.json;
    }).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.timeout("15 seconds"),
      Effect.mapError((error) =>
        isTokenFlowError(error) ? error : new TokenFlowError({ stage: "report" }),
      ),
    );
  });
  return TokenFlowCli.of({ installation, install, uninstall, state, invalidate, invoke, request });
});

export const layer = Layer.effect(TokenFlowCli, make);
