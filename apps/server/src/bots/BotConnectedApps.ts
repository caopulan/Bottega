import {
  BotAppBinding,
  BotAppId,
  BotAppTool,
  BotAppCallResult,
  BotAppRequest,
  BotRequestError,
  isRuntimeModeAbove,
  type BotAppCall,
  type BotAppConfigure,
  type BotAppDecision,
  type ThreadId,
} from "@renaissancemind/contracts";
import { randomUuidV4 } from "@renaissancemind/provider-core/server/randomUuid";
import * as HostProcess from "@renaissancemind/shared/HostProcess";
import * as KeyedLock from "@renaissancemind/shared/KeyedLock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Redacted from "effect/Redacted";
import * as BotStore from "./BotStore.ts";
import * as Secrets from "../auth/ServerSecretStore.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as Client from "./ConnectedAppMcpClient.ts";

type AppId = typeof BotAppId.Type;
type Binding = {
  app_id: AppId;
  scope: "read" | "write" | null;
  secret_name: string | null;
  status: typeof BotAppBinding.Type.status;
  tools: string;
  revision: number;
};
type Request = {
  id: string;
  bot_id: string;
  app_id: AppId;
  name: string;
  thread_id: ThreadId;
  binding_revision: number;
  args: string;
  state: typeof BotAppCallResult.Type.state;
  result: string;
};
const invalid = (reason: BotRequestError["reason"]) => new BotRequestError({ reason });
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeTools = Schema.decodeSync(Schema.fromJsonString(Schema.Array(BotAppTool)));
const decodeArgs = Schema.decodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
const decodeEndpoint = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Struct({ url: Schema.String, token: Schema.optionalKey(Schema.String) }),
  ),
);
const requestResult = (r: Request) => ({
  id: r.id,
  state: r.state,
  result: JSON.parse(r.result) as unknown,
});

export const make = Effect.gen(function* () {
  const store = yield* BotStore.BotStore;
  const secrets = yield* Secrets.ServerSecretStore;
  const threads = yield* ProjectionStore.ProjectionStoreV2;
  const environment = yield* HostProcess.Environment;
  const sql = store.sql;
  const locks = yield* KeyedLock.make<string>();
  yield* sql`UPDATE bot_app_requests SET state='unknown' WHERE state='running'`;
  const binding = Effect.fn("BotConnectedApps.binding")(function* (botId: string, appId: AppId) {
    const [row] =
      yield* sql<Binding>`SELECT * FROM bot_app_bindings WHERE bot_id=${botId} AND app_id=${appId}`;
    return row ?? null;
  });
  const list = Effect.fn("BotConnectedApps.list")(function* (botId: string) {
    yield* store.profile(botId);
    const rows = yield* sql<Binding>`SELECT * FROM bot_app_bindings WHERE bot_id=${botId}`;
    return BotAppId.literals.map((appId) => {
      const row = rows.find((b) => b.app_id === appId);
      const prefix = appId.toUpperCase();
      return {
        appId,
        scope: row?.scope ?? null,
        status: row?.scope
          ? row.status
          : environment[prefix + "_MCP_URL"] ||
              (appId === "composio" && environment.COMPOSIO_API_KEY)
            ? ("configured" as const)
            : ("unbound" as const),
        tools: row?.scope ? decodeTools(row.tools) : [],
        revision: row?.revision ?? 0,
      };
    });
  });
  const endpoint = Effect.fn("BotConnectedApps.endpoint")(function* (row: Binding) {
    if (!row.scope || !row.secret_name) return yield* invalid("state");
    const value = yield* secrets.get(row.secret_name);
    if (Option.isNone(value)) return yield* invalid("state");
    return decodeEndpoint(new TextDecoder().decode(value.value));
  });
  const check = Effect.fn("BotConnectedApps.check")(function* (botId: string, appId: AppId) {
    const current = yield* binding(botId, appId);
    if (!current?.scope) return yield* invalid("state");
    const result = yield* Effect.result(
      Effect.flatMap(endpoint(current), (ep) => Client.withConnection(ep, Client.listRemoteTools)),
    );
    const tools = result._tag === "Success" ? yield* encodeJson(result.success) : "[]";
    const changed = tools !== current.tools;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`UPDATE bot_app_bindings SET status=${result._tag === "Success" ? "connected" : "error"},tools=${tools},revision=revision+${Number(changed)} WHERE bot_id=${botId} AND app_id=${appId} AND revision=${current.revision}`;
        if (changed)
          yield* sql`UPDATE bot_app_requests SET state='rejected' WHERE bot_id=${botId} AND app_id=${appId} AND state='pending'`;
      }),
    );
    yield* store.changed;
    return yield* list(botId);
  });
  const configure = Effect.fn("BotConnectedApps.configure")(function* (
    input: typeof BotAppConfigure.Type,
  ) {
    return yield* locks.withLock(
      input.botId,
      Effect.gen(function* () {
        yield* store.requireEnabled;
        yield* store.profile(input.botId);
        const old = yield* binding(input.botId, input.appId);
        if ((old?.revision ?? 0) !== input.expectedRevision) return yield* invalid("conflict");
        let secretName: string | null = null;
        if (input.scope) {
          let ep: Client.Endpoint;
          if (input.endpoint) {
            ep = {
              url: Redacted.value(input.endpoint),
              ...(input.token ? { token: Redacted.value(input.token) } : {}),
            };
          } else if (old?.secret_name) {
            ep = yield* endpoint(old);
          } else {
            const prefix = input.appId.toUpperCase();
            const url =
              environment[prefix + "_MCP_URL"] ??
              (input.appId === "composio" && environment.COMPOSIO_API_KEY
                ? "https://connect.composio.dev/mcp"
                : undefined);
            const token =
              environment[prefix + "_MCP_TOKEN"] ??
              (input.appId === "composio" ? environment.COMPOSIO_API_KEY : undefined);
            if (!url) return yield* invalid("state");
            ep = { url, ...(token ? { token } : {}) };
          }
          ep.url = yield* Effect.try({
            try: () => Client.validateEndpoint(ep.url),
            catch: () => invalid("state"),
          });
          secretName = "bot-connector-" + (yield* randomUuidV4);
          yield* secrets.set(secretName, new TextEncoder().encode(yield* encodeJson(ep)));
        }
        const next = (old?.revision ?? 0) + 1;
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`INSERT INTO bot_app_bindings(bot_id,app_id,scope,secret_name,status,tools,revision)
          VALUES(${input.botId},${input.appId},${input.scope},${secretName},${input.scope ? "configured" : "unbound"},'[]',${next})
          ON CONFLICT(bot_id,app_id) DO UPDATE SET scope=excluded.scope,secret_name=excluded.secret_name,status=excluded.status,tools=excluded.tools,revision=excluded.revision`;
              yield* sql`UPDATE bot_app_requests SET state='rejected' WHERE bot_id=${input.botId} AND app_id=${input.appId} AND state='pending'`;
            }),
          )
          .pipe(
            Effect.onError(() =>
              secretName ? secrets.remove(secretName).pipe(Effect.ignore) : Effect.void,
            ),
          );
        if (old?.secret_name) yield* secrets.remove(old.secret_name);
        yield* store.changed;
        return yield* list(input.botId);
      }),
    );
  });
  const owner = Effect.fn("BotConnectedApps.owner")(function* (threadId: ThreadId) {
    yield* store.requireEnabled;
    const owner = yield* store.turnOwner(threadId);
    const shell = yield* threads.getThreadShell(threadId);
    if (!owner || !shell || shell.deletedAt !== null) return yield* invalid("state");
    const bot = yield* store.profile(owner.botId);
    if (
      bot.lifecycle !== "active" ||
      isRuntimeModeAbove(shell.runtimeMode, bot.runtimeMode) ||
      (owner.projectId && !bot.projectIds.includes(owner.projectId))
    )
      return yield* invalid("project");
    if (owner.itemId) {
      const item = yield* store.detail({ botId: owner.botId, itemId: owner.itemId });
      if (item.threadId !== threadId || item.state === "cancelled" || item.state === "stopping")
        return yield* invalid("state");
    } else if ((yield* store.homeOwner(threadId, true)) !== bot.id) return yield* invalid("state");
    return bot.id;
  });
  const tools = Effect.fn("BotConnectedApps.tools")(function* (threadId: ThreadId) {
    return (yield* list(yield* owner(threadId)))
      .filter((b) => b.scope !== null)
      .map((b) => ({
        ...b,
        tools: b.scope === "read" ? b.tools.filter((t) => t.readOnly) : b.tools,
      }));
  });
  const getRequest = Effect.fn("BotConnectedApps.getRequest")(function* (id: string) {
    const [row] = yield* sql<Request>`SELECT * FROM bot_app_requests WHERE id=${id}`;
    if (!row) return yield* invalid("not_found");
    return row;
  });
  const run = Effect.fn("BotConnectedApps.run")(function* (
    row: Request,
    current: Binding,
    readOnly: boolean,
  ) {
    const claimed =
      yield* sql`UPDATE bot_app_requests SET state='running' WHERE id=${row.id} AND state='pending' RETURNING id`;
    if (!claimed.length) return requestResult(yield* getRequest(row.id));
    const outcome = yield* Effect.result(
      Effect.flatMap(endpoint(current), (ep) =>
        Client.withConnection(ep, async (rpc) => {
          const available = await Client.listRemoteTools(rpc);
          const match = available.find((t) => t.name === row.name);
          const expected = decodeTools(current.tools).find((t) => t.name === row.name);
          if (
            !match ||
            !expected ||
            match.description !== expected.description ||
            match.readOnly !== expected.readOnly ||
            JSON.stringify(match.inputSchema) !== JSON.stringify(expected.inputSchema) ||
            (readOnly && !match.readOnly)
          )
            throw new Error("Tool is not permitted or changed");
          return rpc("tools/call", { name: row.name, arguments: decodeArgs(row.args) });
        }),
      ),
    );
    // An uncertain external outcome is never retried automatically.
    const result = outcome._tag === "Success" ? yield* encodeJson(outcome.success ?? null) : "null";
    const failed =
      outcome._tag === "Success" &&
      typeof outcome.success === "object" &&
      outcome.success !== null &&
      "isError" in outcome.success &&
      outcome.success.isError === true;
    yield* sql`UPDATE bot_app_requests SET state=${outcome._tag === "Success" ? (failed ? "failed" : "completed") : "unknown"},result=${result} WHERE id=${row.id} AND state='running'`;
    yield* store.changed;
    return requestResult(yield* getRequest(row.id));
  });
  const call = Effect.fn("BotConnectedApps.call")(function* (
    threadId: ThreadId,
    input: typeof BotAppCall.Type,
  ) {
    const botId = yield* owner(threadId);
    return yield* locks.withLock(
      botId,
      Effect.gen(function* () {
        yield* owner(threadId);
        const args = yield* encodeJson(input.args);
        if (new TextEncoder().encode(args).length > 32 * 1024) return yield* invalid("state");
        const [prior] =
          yield* sql<Request>`SELECT * FROM bot_app_requests WHERE thread_id=${threadId} AND request_id=${input.requestId}`;
        if (prior) {
          if (prior.app_id !== input.appId || prior.name !== input.name || prior.args !== args)
            return yield* invalid("conflict");
          return requestResult(prior);
        }
        const current = yield* binding(botId, input.appId);
        if (!current?.scope || current.status !== "connected") return yield* invalid("state");
        const tool = decodeTools(current.tools).find((t) => t.name === input.name);
        if (!tool || (!tool.readOnly && current.scope !== "write")) return yield* invalid("state");
        const id = yield* randomUuidV4;
        const at = DateTime.formatIso(yield* DateTime.now);
        yield* sql`INSERT INTO bot_app_requests(id,bot_id,app_id,name,thread_id,request_id,binding_revision,args,state,created_at)
        VALUES(${id},${botId},${input.appId},${input.name},${threadId},${input.requestId},${current.revision},${args},'pending',${at})`;
        yield* store.changed;
        const row = yield* getRequest(id);
        return tool.readOnly ? yield* run(row, current, true) : requestResult(row);
      }),
    );
  });
  const requests = Effect.fn("BotConnectedApps.requests")(function* (botId: string) {
    yield* store.profile(botId);
    const rows =
      yield* sql<Request>`SELECT * FROM bot_app_requests WHERE bot_id=${botId} AND state IN ('pending','running','unknown') ORDER BY created_at DESC LIMIT 30`;
    return rows.map((r): typeof BotAppRequest.Type => ({
      ...requestResult(r),
      appId: r.app_id,
      name: r.name,
      threadId: r.thread_id,
      args: decodeArgs(r.args),
    }));
  });
  const decide = Effect.fn("BotConnectedApps.decide")(function* (
    input: typeof BotAppDecision.Type,
  ) {
    return yield* locks.withLock(
      input.botId,
      Effect.gen(function* () {
        const row = yield* getRequest(input.id);
        if (row.bot_id !== input.botId) return yield* invalid("state");
        if (row.state !== "pending") return requestResult(row);
        if (!input.approve) {
          yield* sql`UPDATE bot_app_requests SET state='rejected' WHERE id=${row.id} AND state='pending'`;
          yield* store.changed;
          return requestResult(yield* getRequest(row.id));
        }
        const botId = yield* owner(row.thread_id);
        if (botId !== row.bot_id) return yield* invalid("state");
        const current = yield* binding(botId, row.app_id);
        if (current?.scope !== "write" || current.revision !== row.binding_revision)
          return yield* invalid("state");
        return yield* run(row, current, false);
      }),
    );
  });
  const status = Effect.fn("BotConnectedApps.status")(function* (threadId: ThreadId, id: string) {
    yield* owner(threadId);
    const row = yield* getRequest(id);
    if (row.thread_id !== threadId) return yield* invalid("state");
    return requestResult(row);
  });
  return {
    list,
    configure,
    check: (botId: string, appId: AppId) => locks.withLock(botId, check(botId, appId)),
    tools,
    call,
    requests,
    decide,
    status,
  };
});
