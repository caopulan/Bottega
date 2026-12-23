import {
  TokenFlowError,
  type TokenFlowCommand,
  type TokenFlowResult,
  type TokenFlowStatus,
  type TokenFlowReportInput,
  type TokenFlowReport,
} from "@renaissancemind/contracts";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TokenFlowCli from "./TokenFlowCli.ts";
import * as TokenFlowManager from "./TokenFlowManager.ts";
import * as TokenFlowReports from "./TokenFlowReports.ts";

const Login = Schema.Struct({
  device_code: Schema.NonEmptyString,
  user_code: Schema.NonEmptyString,
  expires_at: Schema.String,
});
const Enrollment = Schema.Struct({
  device_code: Schema.NonEmptyString,
  request_id: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/)),
  expires_at: Schema.String,
});
const Approval = Schema.Union([
  Schema.Struct({ status: Schema.Literal("pending") }),
  Schema.Struct({
    status: Schema.Literal("approved"),
    token: Schema.NonEmptyString,
    device_id: Schema.NonEmptyString,
  }),
]);

export class TokenFlow extends Context.Service<
  TokenFlow,
  {
    readonly status: Effect.Effect<TokenFlowStatus, TokenFlowError>;
    readonly report: (
      input: TokenFlowReportInput,
    ) => Effect.Effect<TokenFlowReport, TokenFlowError>;
    readonly manage: (command: TokenFlowCommand) => Effect.Effect<TokenFlowResult, TokenFlowError>;
  }
>()("bottega/usage/TokenFlow") {}

function collectorActive(state: TokenFlowCli.State, now: number) {
  const checkedAt = Date.parse(state.background?.checkedAt ?? "");
  return checkedAt <= now && now - checkedAt < 90_000;
}

const make = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const marker = path.join(stateDir, "token-flow-enabled");
  const settings = yield* ServerSettings.ServerSettingsService;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const platform = yield* HostProcess.Platform;
  const cli = yield* TokenFlowCli.TokenFlowCli;
  const reports = yield* TokenFlowReports.TokenFlowReports;
  const manageDevices = yield* TokenFlowManager.make;
  const lock = yield* Semaphore.make(1);
  let enabled = yield* fs.exists(marker).pipe(Effect.orElseSucceed(() => false));
  let running = false;
  let failed = false;
  let activeRun: Deferred.Deferred<void> | undefined;
  let pending:
    | {
        server: string;
        code: string;
        name: string;
        expires: number;
        enrollment?: { managerId: string; requestId: string };
        approval?: Extract<typeof Approval.Type, { status: "approved" }>;
      }
    | undefined;
  const deviceName = environment.getDescriptor.pipe(
    Effect.map((d) => d.label.trim().slice(0, 120)),
  );
  const invalidate = Effect.andThen(cli.invalidate, reports.clear);
  const status = Effect.gen(function* () {
    const installation = yield* cli.installation;
    const active = enabled && installation.compatible;
    const state = active ? yield* cli.state.pipe(Effect.orElseSucceed(() => null)) : null;
    const config = state?.config;
    const now = yield* Clock.currentTimeMillis;
    return {
      ...installation,
      enabled,
      running,
      failed:
        failed ||
        (active && !state) ||
        Boolean(state?.background?.error && collectorActive(state, now)),
      account: config?.apiToken ? "api" : config?.deviceToken ? "device" : "local",
      deviceId: config?.deviceId ?? null,
      deviceName: config?.deviceName ?? null,
      serverUrl: state ? TokenFlowCli.tokenFlowServer(state) : null,
      paused: config?.autoSyncPaused ?? false,
      lastSyncAt: config?.lastSyncAt ?? null,
      scannedAt: state?.summary?.scannedAt ?? null,
    } satisfies TokenFlowStatus;
  }).pipe(Effect.withSpan("TokenFlow.status"));

  const report = Effect.fn("TokenFlow.report")(function* (input: TokenFlowReportInput) {
    if (!enabled) return yield* new TokenFlowError({ stage: "disabled" });
    return yield* reports.read(input);
  });
  const refresh = Effect.fn("TokenFlow.refresh")(function* (
    mode: "automatic" | "manual" | "rename",
  ) {
    if (!enabled) return;
    yield* cli.invalidate;
    const state = yield* cli.state;
    const config = state.config;
    const name = yield* deviceName;
    // API-key uploads derive their device ID from the name. Changing it would duplicate history.
    const rename = !config?.apiToken && name && name !== config?.deviceName;
    const renamed = rename
      ? yield* Effect.result(cli.invoke("configure", { deviceName: name }))
      : undefined;
    if (
      mode !== "rename" &&
      (mode === "manual" ||
        (!config?.autoSyncPaused && !collectorActive(state, yield* Clock.currentTimeMillis)))
    ) {
      yield* cli
        .invoke(config?.apiToken || config?.deviceToken ? "sync" : "scan")
        .pipe(Effect.ensuring(reports.expire));
    }
    if (renamed?._tag === "Failure") return yield* renamed.failure;
  });
  const run = Effect.fn("TokenFlow.run")(function* (mode: "automatic" | "manual" | "rename") {
    if (!enabled) return Effect.void;
    if (running && mode !== "rename") {
      return activeRun ? Deferred.await(activeRun) : Effect.void;
    }
    const done = yield* Deferred.make<void>();
    if (mode !== "rename") {
      running = true;
      activeRun = done;
    }
    const task = Effect.gen(function* () {
      if (!enabled) return;
      const result = yield* refresh(mode).pipe(Effect.result, Effect.ensuring(cli.invalidate));
      if (mode !== "rename" || result._tag === "Failure") failed = result._tag === "Failure";
    }).pipe(
      lock.withPermits(1),
      Effect.ensuring(
        Effect.gen(function* () {
          if (mode !== "rename") {
            running = false;
            if (activeRun === done) activeRun = undefined;
          }
          yield* Deferred.succeed(done, undefined);
        }),
      ),
    );
    yield* Effect.forkIn(task, scope);
    return Deferred.await(done);
  });
  const enable = Effect.gen(function* () {
    yield* fs
      .writeFileString(marker, "1\n")
      .pipe(Effect.mapError(() => new TokenFlowError({ stage: "settings" })));
    enabled = true;
    yield* Effect.asVoid(run("automatic"));
  });
  const changeSettings = Effect.fn("TokenFlow.changeSettings")(function* (
    command: TokenFlowCommand,
  ): Effect.fn.Return<TokenFlowResult, TokenFlowError> {
    const { action } = command;
    if (action === "disable" || action === "uninstall") {
      yield* fs
        .remove(marker, { force: true })
        .pipe(Effect.mapError(() => new TokenFlowError({ stage: "settings" })));
      enabled = false;
      failed = false;
      pending = undefined;
      yield* invalidate;
      if (action === "uninstall") yield* cli.uninstall;
      return {};
    }
    if (action === "enable" || action === "prepareDevice") {
      if (!(yield* cli.installation).compatible) yield* cli.install;
      if (action === "enable") {
        yield* enable;
        return {};
      }
    } else if (!enabled && action !== "finishDevice")
      return yield* new TokenFlowError({ stage: "disabled" });
    yield* cli.invalidate;
    if (action === "pause" || action === "resume") {
      yield* cli.invoke("configure", { paused: action === "pause" });
      yield* cli.invalidate;
      if (action === "resume") yield* Effect.asVoid(run("automatic"));
      return {};
    }
    if (action === "logout") {
      pending = undefined;
      yield* cli.invoke("logout");
      yield* invalidate;
      return {};
    }
    const state = yield* cli.state;
    const server = TokenFlowCli.tokenFlowServer(state);
    if (state.config?.deviceToken || state.config?.apiToken) {
      pending = undefined;
      if (action === "prepareDevice" || action === "finishDevice") return { alreadyLinked: true };
      return yield* new TokenFlowError({ stage: "account" });
    }
    if (!server) return yield* new TokenFlowError({ stage: "account" });
    if (action === "prepareDevice") {
      if (server !== TokenFlowCli.defaultServer)
        return yield* new TokenFlowError({ stage: "account" });
      const now = yield* Clock.currentTimeMillis;
      if (pending?.enrollment?.managerId === command.managerId && pending.expires > now)
        return { requestId: pending.enrollment.requestId };
      const name = yield* deviceName;
      const start = yield* cli
        .request(server, "/api/device/start", {
          body: { device_name: name, platform, bottega_manager: command.managerId },
        })
        .pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Enrollment)),
          Effect.mapError(() => new TokenFlowError({ stage: "account" })),
        );
      pending = {
        server,
        code: start.device_code,
        name,
        expires: Date.parse(start.expires_at),
        enrollment: { managerId: command.managerId, requestId: start.request_id },
      };
      return { requestId: start.request_id };
    }
    if (action === "login") {
      const name = yield* deviceName;
      const start = yield* cli
        .request(server, "/api/device/start", { body: { device_name: name, platform } })
        .pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Login)),
          Effect.mapError(() => new TokenFlowError({ stage: "account" })),
        );
      pending = { server, code: start.device_code, name, expires: Date.parse(start.expires_at) };
      return {
        verificationUrl: server + "/device/verify?code=" + encodeURIComponent(start.user_code),
      };
    }
    if (
      !pending ||
      pending.server !== server ||
      (action === "finishDevice"
        ? pending.enrollment?.requestId !== command.requestId
        : !!pending.enrollment) ||
      !(pending.expires > (yield* Clock.currentTimeMillis))
    )
      return yield* new TokenFlowError({ stage: "account" });
    const approval =
      pending.approval ??
      (yield* cli.request(server, "/api/device/poll", { body: { device_code: pending.code } }).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Approval)),
        Effect.mapError(() => new TokenFlowError({ stage: "account" })),
      ));
    if (approval.status === "pending") return { pending: true };
    // Poll consumes the private code. Retry a failed CLI write without minting a second device.
    pending.approval = approval;
    yield* cli.invoke("authorize", {
      serverUrl: server,
      deviceName: pending.name,
      token: approval.token,
      deviceId: approval.device_id,
    });
    pending = undefined;
    yield* invalidate;
    if (action === "finishDevice" && state.config?.autoSyncPaused) {
      yield* cli.invoke("configure", { paused: false });
      yield* cli.invalidate;
    }
    if (action === "finishDevice" && !enabled) yield* enable;
    else yield* Effect.asVoid(run("automatic"));
    return {};
  }, lock.withPermits(1));

  const manage = Effect.fn("TokenFlow.manage")(function* (command: TokenFlowCommand) {
    if (
      command.action === "managerLogin" ||
      command.action === "managerStatus" ||
      command.action === "disconnectManager" ||
      command.action === "approveDevices"
    )
      return yield* manageDevices(command, yield* deviceName);
    if (command.action !== "sync") return yield* changeSettings(command);
    if (!enabled) return yield* new TokenFlowError({ stage: "disabled" });
    yield* reports.expire;
    const wait = yield* run("manual");
    yield* Effect.timeoutOption(wait, "5 seconds");
    return {};
  });

  const changes = yield* settings.subscribeChanges;
  yield* changes.pipe(
    Stream.map((s) => s.environmentName),
    Stream.changes,
    Stream.runForEach(() => run("rename")),
    Effect.forkScoped,
  );
  yield* run("automatic").pipe(Effect.repeat(Schedule.spaced("10 minutes")), Effect.forkScoped);
  return TokenFlow.of({ status, report, manage });
});

export const layerService = Layer.effect(TokenFlow, make).pipe(
  Layer.provide(TokenFlowReports.layer),
);
export const layer = layerService.pipe(Layer.provide(TokenFlowCli.layer));
