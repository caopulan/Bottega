import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { TokenFlowError, type ServerSettings } from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
import * as Settings from "../serverSettings.ts";
import * as TokenFlow from "./TokenFlow.ts";
import * as TokenFlowCli from "./TokenFlowCli.ts";
import * as TokenFlowReports from "./TokenFlowReports.ts";

const runtime = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const cliLayer = (overrides: Partial<TokenFlowCli.TokenFlowCli["Service"]>) =>
  Layer.succeed(
    TokenFlowCli.TokenFlowCli,
    TokenFlowCli.TokenFlowCli.of({
      installation: Effect.succeed({ managed: false, compatible: true, version: "0.2.98" }),
      state: Effect.succeed({ config: null, background: null, summary: null }),
      install: Effect.die("Unexpected installation"),
      uninstall: Effect.die("Unexpected removal"),
      invalidate: Effect.void,
      request: () => Effect.die("Unexpected network request"),
      invoke: () => Effect.die("Unexpected CLI command"),
      ...overrides,
    }),
  );

const at = "2026-12-14T08:00:00Z";
const session = {
  sessionId: "native",
  title: "Old title",
  projectPath: "/work/repo/sub/task",
  models: ["gpt-5"],
  lastUsedAt: at,
  totalTokens: 100,
  cachedInputTokens: 15,
  outputTokens: 20,
  costUsd: "0.000004",
  unpricedTokens: 0,
};

describe("Token Flow reports", () => {
  it.effect(
    "uses native IDs before the nearest project root and pages a single cached session scan",
    () => {
      let reads = 0;
      const cli = cliLayer({
        invoke: (action) =>
          Effect.sync(() => {
            assert.equal(action, "session-usage");
            reads++;
            return {
              agent: "codex",
              scannedAt: at,
              skippedLogs: 1,
              sessions: [
                session,
                {
                  ...session,
                  sessionId: "child",
                  parentSessionId: "native",
                  projectPath: "/tmp/job",
                  title: "Child",
                },
                ...Array.from({ length: 26 }, (_, i) => ({ ...session, sessionId: "local-" + i })),
                {
                  ...session,
                  sessionId: null,
                  projectPath: null,
                  costUsd: null,
                  unpricedTokens: 100,
                },
              ],
            };
          }),
      });
      return Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
        VALUES ('repo','Repo','/work/repo','[]',${at},${at}),('sub','Sub','/work/repo/sub','[]',${at},${at})`;
        yield* sql`INSERT INTO orchestration_v2_projection_threads
        (thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,payload_json)
        VALUES ('thread','repo','Bottega title','codex','auto','default',${at},${at},'{}')`;
        yield* sql`INSERT INTO orchestration_v2_projection_provider_threads
        (provider_thread_id,thread_id,provider,driver,status,updated_at,payload_json)
        VALUES ('provider','thread','codex','codex','idle',${at},'{"nativeThreadRef":{"nativeId":"native"}}')`;
        const reports = yield* TokenFlowReports.TokenFlowReports;
        const overview = yield* reports.read({ view: "projects", days: 30, offset: 0 });
        assert.deepEqual(
          overview.rows.map((r) => [r.name, r.sessionCount, r.cost]),
          [
            ["Sub", 26, 0.000104],
            ["Repo", 2, 0.000008],
            [null, 1, null],
          ],
        );
        assert.equal(overview.tokens, 2900);
        assert.isTrue(overview.unpriced);
        assert.equal(overview.skippedLogs, 1);
        const linked = yield* reports.read({
          view: "sessions",
          days: 30,
          offset: 0,
          project: "id:repo",
        });
        assert.equal(linked.rows[0]?.name, "Bottega title");
        assert.equal(linked.rows[1]?.name, "Child");
        assert.equal(linked.tokens, 200);
        const page = yield* reports.read({
          view: "sessions",
          days: 30,
          offset: 25,
          project: "id:sub",
        });
        assert.equal(page.rows.length, 1);
        assert.equal(page.count, 26);
        assert.equal(page.tokens, 2600);
        assert.equal(page.cached, 390);
        assert.equal(reads, 1);
      }).pipe(
        Effect.provide(
          TokenFlowReports.layer.pipe(
            Layer.provide(cli),
            Layer.provideMerge(Sqlite.layerMemory),
            Layer.provide(runtime),
          ),
        ),
      );
    },
  );

  it.effect(
    "keeps chart totals independent of model pages and groups UTC hours on the reporting device",
    () => {
      const models = Array.from({ length: 29 }, (_, index) => ({
        model: "model-" + index,
        agent: ["claude", "gemini", "opencode"][index] ?? "codex",
        total_tokens: ["157", "115", "160"][index] ?? "112",
        input_tokens: "100",
        cached_input_tokens: "40",
        cache_creation_tokens: index === 0 || index === 2 ? "5" : "0",
        output_tokens: "12",
        reasoning_output_tokens: index === 0 ? "0" : "3",
        total_cost_usd: "0.000001",
        unpriced_buckets: "0",
      }));
      const cli = cliLayer({
        invoke: (action, params) =>
          Effect.sync(() => {
            assert.equal(action, "dashboard");
            const url = new URL(String(params?.path), "https://tokenflow.local");
            const end = String(url.searchParams.get("to"));
            const start = String(url.searchParams.get("from"));
            if (url.pathname.endsWith("/heatmap")) {
              assert.equal(Date.parse(end) - Date.parse(start), 364 * 86_400_000);
              return {
                days: [start, end].map((date) => ({
                  date,
                  total_tokens: "3344",
                  total_cost_usd: "0.000029",
                })),
              };
            }
            assert.equal(end, start);
            if (url.pathname.endsWith("/hourly")) {
              return {
                hours: [
                  { hour: "2026-12-13T23", total_tokens: "3344", total_cost_usd: "0.000029" },
                  { hour: "invalid", total_tokens: "100", total_cost_usd: "0" },
                ],
              };
            }
            return {
              totals: {
                ...models[0],
                total_tokens: "3344",
                total_cost_usd: "0.000029",
                reasoning_output_tokens: "84",
                output_tokens: "348",
              },
              models,
              devices: [],
            };
          }),
      });
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(at));
        const reports = yield* TokenFlowReports.TokenFlowReports;
        const first = yield* reports.read({ view: "local", days: 1, offset: 0 });
        const next = yield* reports.read({ view: "local", days: 1, offset: 25 });
        assert.equal(next.rows.length, 4);
        assert.deepEqual(next.dashboard, first.dashboard);
        const chart = first.dashboard;
        assert.isDefined(chart);
        assert.equal(chart.input, 2990);
        assert.equal(chart.output, 354);
        assert.equal(chart.input + chart.output, first.tokens);
        assert.equal(chart.reasoning, 84);
        assert.equal(chart.models.length, 8);
        assert.equal(chart.models.at(-1)?.name, null);
        assert.equal(chart.models.at(-1)?.cost, 0.000022);
        assert.equal(chart.agents[0]?.tokens, 2912);
        assert.equal(first.trend.length, 1);
        assert.equal(chart.history.length, 1);
        const date = DateTime.toDateUtc(DateTime.makeUnsafe("2026-12-13T23:00:00Z"));
        assert.equal(chart.hourly?.tokens.byWeekday[date.getDay()]?.[date.getHours()], 3344);
        assert.equal(chart.hourly?.cost.activeDays, 1);
        assert.equal(chart.hourly?.tokens.daysByHour[date.getHours()], 1);
      }).pipe(
        Effect.provide(
          TokenFlowReports.layer.pipe(
            Layer.provide(cli),
            Layer.provide(Sqlite.layerMemory),
            Layer.provide(runtime),
          ),
        ),
      );
    },
  );

  it.effect(
    "coalesces concurrent dashboard loads, caches account devices, filters by deviceId, and never carries stale results across accounts",
    () => {
      let token = "first";
      let calls = 0;
      let offline = false;
      let revoked = false;
      const seenDeviceIds: (string | null)[] = [];
      const cli = cliLayer({
        state: Effect.sync(() => ({
          config: { deviceToken: token, deviceId: "dev_office", deviceName: "Office" },
          summary: null,
          background: null,
        })),
        request: (_server, url, options) =>
          Effect.gen(function* () {
            assert.equal(options.bearer, token);
            calls++;
            if (revoked && url.includes("/hourly"))
              return yield* new TokenFlowError({ stage: "account" });
            if (offline) return yield* new TokenFlowError({ stage: "report" });
            if (url === "/api/me") return { authenticated: true, user: { id: "usr_1" } };
            if (url === "/api/devices") {
              return {
                devices: [
                  { id: "dev_office", name: "Office", last_sync_at: at },
                  { id: "dev_laptop", name: "Laptop", last_sync_at: null },
                ],
              };
            }
            const parsed = new URL(url, "https://tokenflow.local");
            if (parsed.pathname.endsWith("/summary")) {
              seenDeviceIds.push(parsed.searchParams.get("device_id"));
            }
            if (url.includes("/heatmap")) return { days: [] };
            if (url.includes("/hourly")) return yield* new TokenFlowError({ stage: "report" });
            const filtered = parsed.searchParams.get("device_id") === "dev_laptop";
            return {
              totals: {
                total_tokens: filtered ? "200" : "894",
                cached_input_tokens: "55",
                output_tokens: "88",
                total_cost_usd: "0",
                unpriced_buckets: "1",
              },
              models: [],
              devices: filtered
                ? [
                    {
                      device_id: "dev_laptop",
                      device_name: "Laptop",
                      total_tokens: "200",
                      cached_input_tokens: "55",
                      output_tokens: "88",
                      total_cost_usd: "0",
                      unpriced_buckets: "1",
                    },
                  ]
                : [],
            };
          }),
      });
      return Effect.gen(function* () {
        const reports = yield* TokenFlowReports.TokenFlowReports;
        const read = reports.read({ view: "cloud", days: 7, offset: 0 });
        const [a, b] = yield* Effect.all([read, read], { concurrency: 2 });
        assert.deepEqual(a, b);
        assert.equal(a.tokens, 894);
        assert.equal(a.accountId, `${TokenFlowCli.defaultServer}\0usr_1`);
        assert.deepEqual(a.accountDevices, [
          { id: "dev_office", name: "Office", lastSyncAt: at },
          { id: "dev_laptop", name: "Laptop", lastSyncAt: null },
        ]);
        assert.isNull(a.cost);
        assert.isUndefined(a.dashboard?.hourly);
        assert.equal(calls, 5);
        const laptop = yield* reports.read({
          view: "cloud",
          days: 7,
          offset: 0,
          deviceId: "dev_laptop",
        });
        assert.equal(laptop.tokens, 200);
        assert.equal(laptop.devices[0]?.deviceId, "dev_laptop");
        assert.equal(laptop.accountDevices?.length, 2);
        assert.equal(calls, 8);
        assert.deepEqual(seenDeviceIds, [null, "dev_laptop"]);
        offline = true;
        yield* TestClock.adjust("61 seconds");
        assert.isTrue((yield* read).stale);
        token = "second";
        assert.equal((yield* Effect.flip(read)).stage, "account");
        offline = false;
        assert.equal((yield* read).tokens, 894);
        yield* reports.expire;
        revoked = true;
        assert.equal((yield* Effect.flip(read)).stage, "account");
        offline = true;
        assert.equal((yield* Effect.flip(read)).stage, "account");
      }).pipe(
        Effect.provide(
          TokenFlowReports.layer.pipe(
            Layer.provide(cli),
            Layer.provide(Sqlite.layerMemory),
            Layer.provide(runtime),
          ),
        ),
      );
    },
  );
});

describe("Token Flow lifecycle", () => {
  it.effect(
    "uses a scoped manager without enabling collection and only exchanges public request IDs",
    () => {
      const id = "btg_" + "a".repeat(22);
      const secret = "tu_btg_" + "s".repeat(43);
      const requestId = "r".repeat(43);
      const manager = { id, label: "Account", expiresAt: "2100-01-01T00:00:00Z" };
      let approved = false;
      let disconnected = false;
      const cli = cliLayer({
        request: (server, endpoint, { body, bearer }) =>
          Effect.sync(() => {
            assert.equal(server, TokenFlowCli.defaultServer);
            if (endpoint === "/api/bottega/start") {
              assert.deepEqual(body, { name: "Office" });
              assert.equal(bearer, undefined);
              return { id, secret };
            }
            assert.equal(bearer, secret);
            if (endpoint === "/api/bottega/status")
              return approved ? manager : { id, pending: true };
            if (endpoint === "/api/bottega/devices") {
              assert.deepEqual(body, { requests: [requestId] });
              return { approved: [requestId] };
            }
            assert.equal(endpoint, "/api/bottega/disconnect");
            disconnected = true;
            return { ok: true };
          }),
      });
      const layer = TokenFlow.layerService.pipe(
        Layer.provide(cli),
        Layer.provide(ServerEnvironment.layer),
        Layer.provide(ServerSecretStore.layer),
        Layer.provide(Settings.layerTest({ environmentName: "Office" })),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "tf-manager-" })),
        Layer.provide(Sqlite.layerMemory),
        Layer.provide(runtime),
      );
      return Effect.gen(function* () {
        const service = yield* TokenFlow.TokenFlow;
        assert.deepEqual(yield* service.manage({ action: "managerStatus" }), {});
        const pending = {
          pendingManagerId: id,
          verificationUrl: TokenFlowCli.defaultServer + "/bottega/verify?code=" + id,
        };
        assert.deepEqual(yield* service.manage({ action: "managerLogin" }), pending);
        assert.deepEqual(yield* service.manage({ action: "managerStatus" }), pending);
        approved = true;
        assert.deepEqual(yield* service.manage({ action: "managerStatus" }), { manager });
        assert.equal(
          (yield* Effect.flip(
            service.manage({
              action: "approveDevices",
              managerId: "btg_" + "b".repeat(22),
              requests: [requestId],
            }),
          )).stage,
          "account",
        );
        assert.deepEqual(
          yield* service.manage({ action: "approveDevices", managerId: id, requests: [requestId] }),
          { approved: [requestId] },
        );
        assert.deepEqual(yield* service.manage({ action: "disconnectManager", managerId: id }), {});
        assert.isTrue(disconnected);
        assert.deepEqual(yield* service.manage({ action: "managerStatus" }), {});
        assert.isFalse((yield* service.status).enabled);
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "installs only on selection, retries a failed credential write and keeps existing logins",
    () => {
      const managerId = "btg_" + "a".repeat(22);
      const requestId = "r".repeat(43);
      let installed = false;
      let polls = 0;
      let attempts = 0;
      let config: TokenFlowCli.State["config"] = { autoSyncPaused: true };
      const cli = cliLayer({
        installation: Effect.sync(() => ({
          managed: installed,
          compatible: installed,
          version: installed ? "0.2.98" : null,
        })),
        install: Effect.sync(() => {
          installed = true;
        }),
        state: Effect.sync(() => ({
          config,
          summary: null,
          background: { checkedAt: "1970-01-01T00:00:00Z" },
        })),
        request: (_server, endpoint, { body, bearer }) =>
          Effect.sync(() => {
            assert.equal(bearer, undefined);
            if (endpoint === "/api/device/start") {
              assert.equal(body?.device_name, "Ubuntu");
              assert.equal(body?.bottega_manager, managerId);
              return {
                device_code: "private",
                request_id: requestId,
                expires_at: "2100-01-01T00:00:00Z",
              };
            }
            assert.equal(endpoint, "/api/device/poll");
            assert.deepEqual(body, { device_code: "private" });
            polls++;
            return { status: "approved", device_id: "unique", token: "private-token" };
          }),
        invoke: (action, params) =>
          Effect.gen(function* () {
            if (action === "configure") {
              assert.deepEqual(params, { paused: false });
              config = { ...config, autoSyncPaused: false };
              return;
            }
            assert.equal(action, "authorize");
            assert.equal(params?.token, "private-token");
            assert.equal(params?.deviceId, "unique");
            if (++attempts === 1) return yield* new TokenFlowError({ stage: "cli" });
            config = { ...config, deviceName: "Ubuntu", deviceToken: "private-token" };
          }),
      });
      const layer = TokenFlow.layerService.pipe(
        Layer.provide(cli),
        Layer.provide(ServerEnvironment.layer),
        Layer.provide(ServerSecretStore.layer),
        Layer.provide(Settings.layerTest({ environmentName: "Ubuntu" })),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "tf-target-" })),
        Layer.provide(Sqlite.layerMemory),
        Layer.provide(runtime),
      );
      return Effect.gen(function* () {
        const service = yield* TokenFlow.TokenFlow;
        assert.isFalse((yield* service.status).managed);
        const prepare = { action: "prepareDevice", managerId } as const;
        const finish = { action: "finishDevice", requestId } as const;
        assert.deepEqual(yield* service.manage(prepare), { requestId });
        assert.isTrue(installed);
        assert.isFalse((yield* service.status).enabled);
        assert.equal(
          (yield* Effect.flip(service.manage({ ...finish, requestId: "x".repeat(43) }))).stage,
          "account",
        );
        assert.equal((yield* Effect.flip(service.manage(finish))).stage, "cli");
        assert.deepEqual(yield* service.manage(prepare), { requestId });
        assert.deepEqual(yield* service.manage(finish), {});
        yield* TestClock.adjust("1 second");
        assert.equal((yield* service.status).account, "device");
        assert.isFalse((yield* service.status).paused);
        assert.deepEqual(yield* service.manage(prepare), { alreadyLinked: true });
        assert.equal(polls, 1);
        assert.equal(attempts, 2);
        yield* service.manage({ action: "disable" });
        assert.deepEqual(yield* service.manage(prepare), { alreadyLinked: true });
        assert.isFalse((yield* service.status).enabled);
        config = { apiToken: "external-key" };
        assert.deepEqual(yield* service.manage(prepare), { alreadyLinked: true });
        config = { serverUrl: "https://other.example" };
        assert.equal((yield* Effect.flip(service.manage(prepare))).stage, "account");
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "keeps device secrets on the server, reuses the active collector, and still allows a manual sync",
    () => {
      let config: NonNullable<TokenFlowCli.State["config"]> = { deviceName: "Lab" };
      let polls = 0;
      const actions: string[] = [];
      const cli = cliLayer({
        state: Effect.sync(() => ({
          config,
          summary: null,
          background: { checkedAt: "1970-01-01T00:00:00Z" },
        })),
        invoke: (action, params) =>
          Effect.sync(() => {
            actions.push(action);
            if (action === "authorize" && typeof params?.token === "string")
              config = { ...config, deviceToken: params.token };
            if (action === "logout") config = { deviceName: "Lab" };
          }),
        request: (_server, endpoint, options) =>
          Effect.sync(() => {
            if (endpoint === "/api/device/start") {
              assert.equal(options.body?.device_name, "Lab");
              return {
                device_code: "private-code",
                user_code: "PUBLIC CODE",
                expires_at: "2100-01-01T00:00:00Z",
              };
            }
            assert.equal(endpoint, "/api/device/poll");
            assert.equal(options.body?.device_code, "private-code");
            return ++polls === 1
              ? { status: "pending" }
              : { status: "approved", token: "private-token", device_id: "device" };
          }),
      });
      const layer = TokenFlow.layerService.pipe(
        Layer.provide(cli),
        Layer.provide(ServerEnvironment.layer),
        Layer.provide(
          Layer.mock(ServerSecretStore.ServerSecretStore)({ get: () => Effect.succeedNone }),
        ),
        Layer.provide(Settings.layerTest({ environmentName: "Lab" })),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "token-flow-auth-" })),
        Layer.provide(Sqlite.layerMemory),
        Layer.provide(runtime),
      );
      return Effect.gen(function* () {
        const service = yield* TokenFlow.TokenFlow;
        yield* service.manage({ action: "enable" });
        assert.deepEqual(yield* service.manage({ action: "login" }), {
          verificationUrl: "https://tokenflow.renaissancemind.ai/device/verify?code=PUBLIC%20CODE",
        });
        assert.deepEqual(yield* service.manage({ action: "confirm" }), { pending: true });
        assert.deepEqual(yield* service.manage({ action: "confirm" }), {});
        yield* TestClock.adjust("1 second");
        assert.equal((yield* service.status).account, "device");
        assert.deepEqual(actions, ["authorize"]);
        yield* service.manage({ action: "sync" });
        yield* TestClock.adjust("1 second");
        yield* service.manage({ action: "logout" });
        assert.deepEqual(actions, ["authorize", "sync", "logout"]);
        assert.equal((yield* service.status).account, "local");
        assert.equal((yield* Effect.flip(service.manage({ action: "confirm" }))).stage, "account");
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "only runs after opt-in, follows live device renames and respects shared pause and API key identity",
    () =>
      Effect.gen(function* () {
        const changes = yield* Queue.unbounded<ServerSettings>();
        const events = yield* Queue.unbounded<string>();
        let config: NonNullable<TokenFlowCli.State["config"]> = {
          deviceToken: "private",
          deviceName: "Old",
        };
        const cli = cliLayer({
          state: Effect.sync(() => ({ config, summary: null, background: null })),
          invoke: (action, params) =>
            Effect.gen(function* () {
              if (typeof params?.deviceName === "string")
                config = { ...config, deviceName: params.deviceName };
              if (typeof params?.paused === "boolean")
                config = { ...config, autoSyncPaused: params.paused };
              yield* Queue.offer(events, action);
              return {};
            }),
        });
        const settings = Layer.effect(
          Settings.ServerSettingsService,
          Effect.gen(function* () {
            const service = yield* Settings.ServerSettingsService;
            return { ...service, subscribeChanges: Effect.succeed(Stream.fromQueue(changes)) };
          }),
        ).pipe(Layer.provide(Settings.layerTest({ environmentName: "Lab" })));
        const layer = TokenFlow.layerService.pipe(
          Layer.provide(cli),
          Layer.provide(ServerEnvironment.layer),
          Layer.provide(
            Layer.mock(ServerSecretStore.ServerSecretStore)({ get: () => Effect.succeedNone }),
          ),
          Layer.provideMerge(settings),
          Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "token-flow-test-" })),
          Layer.provide(Sqlite.layerMemory),
          Layer.provideMerge(runtime),
        );
        yield* Effect.gen(function* () {
          const service = yield* TokenFlow.TokenFlow;
          const serverSettings = yield* Settings.ServerSettingsService;
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const marker = path.join(
            (yield* ServerConfig.ServerConfig).stateDir,
            "token-flow-enabled",
          );
          assert.isFalse((yield* service.status).enabled);
          assert.equal(
            (yield* Effect.flip(service.report({ view: "local", days: 7, offset: 0 }))).stage,
            "disabled",
          );
          yield* TestClock.adjust("10 minutes");
          assert.equal(yield* Queue.size(events), 0);
          yield* service.manage({ action: "enable" });
          assert.isTrue(yield* fs.exists(marker));
          assert.equal(yield* Queue.take(events), "configure");
          assert.equal(yield* Queue.take(events), "sync");
          assert.equal(config.deviceName, "Lab");
          assert.notProperty(yield* service.status, "deviceToken");
          yield* serverSettings.updateSettings({ environmentName: "Desk" });
          yield* Queue.offer(changes, yield* serverSettings.getSettings);
          assert.equal(yield* Queue.take(events), "configure");
          assert.equal(config.deviceName, "Desk");
          yield* service.manage({ action: "pause" });
          assert.equal(yield* Queue.take(events), "configure");
          yield* TestClock.adjust("10 minutes");
          assert.equal(yield* Queue.size(events), 0);
          config = { apiToken: "api", deviceName: "Stable", autoSyncPaused: true };
          yield* service.manage({ action: "resume" });
          assert.equal(yield* Queue.take(events), "configure");
          assert.equal(yield* Queue.take(events), "sync");
          assert.equal(config.deviceName, "Stable");
          yield* TestClock.adjust("10 minutes");
          assert.equal(yield* Queue.take(events), "sync");
          yield* service.manage({ action: "disable" });
          assert.isFalse(yield* fs.exists(marker));
          yield* TestClock.adjust("10 minutes");
          assert.equal(yield* Queue.size(events), 0);
        }).pipe(Effect.provide(layer));
      }),
  );

  it.effect(
    "reads OpenClaw and Hermes bot breakdowns from summary and drills into local bot sessions",
    () => {
      let botReads = 0;
      const cli = cliLayer({
        invoke: (action, params) =>
          Effect.sync(() => {
            if (action === "dashboard") {
              const url = String(params?.path ?? "");
              if (url.startsWith("/api/usage/summary?")) {
                return {
                  totals: {
                    total_tokens: "4600",
                    input_tokens: "3800",
                    cached_input_tokens: "900",
                    output_tokens: "800",
                    total_cost_usd: "0.045000",
                    unpriced_buckets: "0",
                  },
                  models: [
                    {
                      agent: "openclaw",
                      model: "gemini-4-hydrogen",
                      total_tokens: "3300",
                      input_tokens: "2800",
                      cached_input_tokens: "800",
                      output_tokens: "500",
                      total_cost_usd: "0.030000",
                      unpriced_buckets: "0",
                    },
                    {
                      agent: "hermes",
                      model: "kimi-k2.6",
                      total_tokens: "1300",
                      input_tokens: "1000",
                      cached_input_tokens: "100",
                      output_tokens: "300",
                      total_cost_usd: "0.015000",
                      unpriced_buckets: "0",
                    },
                  ],
                  bots: [
                    {
                      agent: "openclaw",
                      bot: "main",
                      bot_name: "笨笨",
                      models: ["gemini-4-hydrogen"],
                      total_tokens: "3300",
                      input_tokens: "2800",
                      cached_input_tokens: "800",
                      output_tokens: "500",
                      total_cost_usd: "0.030000",
                      unpriced_buckets: "0",
                    },
                    {
                      agent: "hermes",
                      bot: "default/feishu",
                      bot_name: "default / feishu",
                      models: ["kimi-k2.6"],
                      total_tokens: "1300",
                      input_tokens: "1000",
                      cached_input_tokens: "100",
                      output_tokens: "300",
                      total_cost_usd: "0.015000",
                      unpriced_buckets: "0",
                    },
                  ],
                  devices: [],
                };
              }
              if (url.startsWith("/api/usage/heatmap?")) return { days: [] };
              if (url.startsWith("/api/usage/hourly?")) return { hours: [] };
            }
            assert.equal(action, "bot-usage");
            botReads++;
            return {
              scannedAt: at,
              skippedLogs: 0,
              bots: [
                {
                  agent: "openclaw",
                  bot: "main",
                  botName: "笨笨",
                  sessionCount: 2,
                  models: ["gemini-4-hydrogen"],
                  lastUsedAt: at,
                  totalTokens: 3300,
                  cachedInputTokens: 800,
                  outputTokens: 500,
                  costUsd: "0.030000",
                  unpricedTokens: 0,
                },
                {
                  agent: "hermes",
                  bot: "default/feishu",
                  botName: "default / feishu",
                  sessionCount: 1,
                  models: ["kimi-k2.6"],
                  lastUsedAt: at,
                  totalTokens: 1300,
                  cachedInputTokens: 100,
                  outputTokens: 300,
                  costUsd: "0.015000",
                  unpricedTokens: 0,
                },
              ],
              sessions: [
                {
                  agent: "openclaw",
                  bot: "main",
                  botName: "笨笨",
                  sessionId: "oc-1",
                  sessionKey: "agent:main:main",
                  title: "日报汇总",
                  models: ["gemini-4-hydrogen"],
                  lastUsedAt: at,
                  totalTokens: 2000,
                  cachedInputTokens: 500,
                  outputTokens: 300,
                  costUsd: "0.018000",
                  unpricedTokens: 0,
                },
                {
                  agent: "openclaw",
                  bot: "main",
                  botName: "笨笨",
                  sessionId: "oc-2",
                  sessionKey: "agent:main:subagent:1",
                  title: "归档子任务",
                  models: ["gemini-4-hydrogen"],
                  lastUsedAt: at,
                  totalTokens: 1300,
                  cachedInputTokens: 300,
                  outputTokens: 200,
                  costUsd: "0.012000",
                  unpricedTokens: 0,
                },
                {
                  agent: "hermes",
                  bot: "default/feishu",
                  botName: "default / feishu",
                  sessionId: "hm-1",
                  title: "飞书值班群",
                  models: ["kimi-k2.6"],
                  lastUsedAt: at,
                  totalTokens: 1300,
                  cachedInputTokens: 100,
                  outputTokens: 300,
                  costUsd: "0.015000",
                  unpricedTokens: 0,
                },
              ],
            };
          }),
      });
      return Effect.gen(function* () {
        const reports = yield* TokenFlowReports.TokenFlowReports;
        const overview = yield* reports.read({ view: "local", days: 7, offset: 0 });
        assert.deepEqual(
          overview.bots?.map((b) => [b.bot, b.name, b.detail, b.tokens]),
          [
            ["openclaw:main", "笨笨", "OpenClaw · main · gemini-4-hydrogen", 3300],
            [
              "hermes:default/feishu",
              "default / feishu",
              "Hermes · default/feishu · kimi-k2.6",
              1300,
            ],
          ],
        );
        const botsList = yield* reports.read({ view: "bots", days: 7, offset: 0 });
        assert.deepEqual(
          botsList.rows.map((r) => [r.bot, r.name, r.sessionCount, r.tokens]),
          [
            ["openclaw:main", "笨笨", 2, 3300],
            ["hermes:default/feishu", "default / feishu", 1, 1300],
          ],
        );
        const mainSessions = yield* reports.read({
          view: "botSessions",
          days: 7,
          offset: 0,
          bot: "openclaw:main",
        });
        assert.deepEqual(
          mainSessions.rows.map((r) => [r.name, r.tokens]),
          [
            ["日报汇总", 2000],
            ["归档子任务", 1300],
          ],
        );
        assert.equal(mainSessions.tokens, 3300);
        assert.equal(botReads, 1);
      }).pipe(
        Effect.provide(
          TokenFlowReports.layer.pipe(
            Layer.provide(cli),
            Layer.provideMerge(Sqlite.layerMemory),
            Layer.provide(runtime),
          ),
        ),
      );
    },
  );

  it.effect(
    "links multi-harness sessions across non-Codex Bottega drivers and attaches canonical repository keys",
    () => {
      const seenParams: Record<string, unknown>[] = [];
      const cli = cliLayer({
        invoke: (action, params) =>
          Effect.sync(() => {
            assert.equal(action, "session-usage");
            seenParams.push(params ?? {});
            return {
              agent: "all",
              scannedAt: at,
              skippedLogs: 0,
              sessions: [
                {
                  ...session,
                  agent: "claude",
                  sessionId: "claude-native-1",
                  projectPath: "/tmp/worktree-claude",
                  title: "Raw Claude title",
                  models: ["claude-sonnet-4-6"],
                  totalTokens: 1500,
                },
                {
                  ...session,
                  agent: "antigravity",
                  sessionId: "agy-native-1",
                  projectPath: null,
                  title: null,
                  models: ["gemini-4-carbon"],
                  totalTokens: 2500,
                },
                {
                  ...session,
                  agent: "pi",
                  sessionId: "pi-unregistered-1",
                  projectPath: "/work/unregistered-clone",
                  title: "Pi standalone task",
                  models: ["claude-sonnet-4-6"],
                  totalTokens: 900,
                },
              ],
            };
          }),
      });
      const repoResolver = Layer.succeed(
        RepositoryIdentityResolver.RepositoryIdentityResolver,
        RepositoryIdentityResolver.RepositoryIdentityResolver.of({
          resolve: (cwd) =>
            Effect.succeed(
              cwd === "/work/repo" || cwd === "/work/unregistered-clone"
                ? {
                    canonicalKey: "github.com/org/shared-repo",
                    locator: {
                      source: "git-remote",
                      remoteName: "origin",
                      remoteUrl: "https://github.com/org/shared-repo.git",
                    },
                  }
                : null,
            ),
        }),
      );
      return Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
        VALUES ('repo','Shared Repo','/work/repo','[]',${at},${at})`;
        yield* sql`INSERT INTO orchestration_v2_projection_threads
        (thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,payload_json)
        VALUES
          ('t-claude','repo','Claude feature thread','claude','auto','default',${at},${at},'{}'),
          ('t-agy','repo','Antigravity refactor thread','antigravity','auto','default',${at},${at},'{}')`;
        yield* sql`INSERT INTO orchestration_v2_projection_provider_threads
        (provider_thread_id,thread_id,provider,driver,status,updated_at,payload_json)
        VALUES
          ('pt-claude','t-claude','claude','claude','idle',${at},'{"nativeThreadRef":{"nativeId":"claude-native-1"}}'),
          ('pt-agy','t-agy','antigravity','antigravity','idle',${at},'{"nativeThreadRef":{"nativeId":"agy-native-1"}}')`;

        const reports = yield* TokenFlowReports.TokenFlowReports;
        const projects = yield* reports.read({ view: "projects", days: 30, offset: 0 });
        assert.equal(seenParams[0]?.allAgents, true);
        assert.deepEqual(
          projects.rows.map((r) => [
            r.name,
            r.projectId,
            r.repositoryKey,
            r.sessionCount,
            r.tokens,
          ]),
          [
            ["Shared Repo", "repo", "github.com/org/shared-repo", 2, 4000],
            ["unregistered-clone", undefined, "github.com/org/shared-repo", 1, 900],
          ],
        );

        const repoSessions = yield* reports.read({
          view: "sessions",
          days: 30,
          offset: 0,
          project: "id:repo",
        });
        assert.deepEqual(
          repoSessions.rows.map((r) => [r.agent, r.name, r.detail, r.tokens]),
          [
            [
              "antigravity",
              "Antigravity refactor thread",
              "Shared Repo · Antigravity · gemini-4-carbon",
              2500,
            ],
            ["claude", "Claude feature thread", "Shared Repo · Claude · claude-sonnet-4-6", 1500],
          ],
        );
      }).pipe(
        Effect.provide(
          TokenFlowReports.layer.pipe(
            Layer.provide(cli),
            Layer.provide(repoResolver),
            Layer.provideMerge(Sqlite.layerMemory),
            Layer.provide(runtime),
          ),
        ),
      );
    },
  );
});
