import {
  TokenFlowError,
  TokenFlowManager,
  type TokenFlowCommand,
  type TokenFlowResult,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { defaultServer, TokenFlowCli } from "./TokenFlowCli.ts";

const secretName = "token-flow-device-manager";
const Credential = Schema.Struct({
  id: TokenFlowManager.fields.id,
  secret: Schema.String.check(Schema.isPattern(/^tu_btg_[A-Za-z0-9_-]{43}$/)),
});
const Status = Schema.Union([
  TokenFlowManager,
  Schema.Struct({ id: Credential.fields.id, pending: Schema.Literal(true) }),
]);
const Approved = Schema.Struct({ approved: Schema.Array(Schema.String) });
const decodeCredential = Schema.decodeEffect(Schema.fromJsonString(Credential));
const encodeCredential = Schema.encodeEffect(Schema.fromJsonString(Credential));
const decodeStatus = Schema.decodeUnknownEffect(Status);
const settingsError = () => new TokenFlowError({ stage: "settings" });
const accountError = () => new TokenFlowError({ stage: "account" });
type Command = Extract<
  TokenFlowCommand,
  { action: "managerLogin" | "managerStatus" | "disconnectManager" | "approveDevices" }
>;
function pending(id: string) {
  return { pendingManagerId: id, verificationUrl: defaultServer + "/bottega/verify?code=" + id };
}

export const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const cli = yield* TokenFlowCli;
  const lock = yield* Semaphore.make(1);
  const forget = secrets.remove(secretName).pipe(Effect.mapError(settingsError));
  const read = Effect.gen(function* () {
    const stored = yield* secrets.get(secretName);
    if (Option.isNone(stored)) return null;
    return yield* decodeCredential(new TextDecoder().decode(stored.value));
  }).pipe(Effect.mapError(settingsError));
  // A manager bearer is bound to the service that issued it, never to an RPC or CLI-supplied URL.
  return Effect.fn("TokenFlowManager.manage")(function* (
    command: Command,
    name: string,
  ): Effect.fn.Return<TokenFlowResult, TokenFlowError> {
    const credential = yield* read;
    if (command.action === "managerLogin" && !credential) {
      const created = yield* cli
        .request(defaultServer, "/api/bottega/start", { body: { name } })
        .pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Credential)),
          Effect.mapError(accountError),
        );
      const encoded = yield* encodeCredential(created).pipe(Effect.mapError(settingsError));
      yield* secrets
        .set(secretName, new TextEncoder().encode(encoded))
        .pipe(Effect.mapError(settingsError));
      return pending(created.id);
    }
    if (!credential) {
      if (command.action === "managerStatus") return {};
      return yield* accountError();
    }
    const { id, secret: bearer } = credential;
    if ("managerId" in command && command.managerId !== id) return yield* accountError();
    if (command.action === "approveDevices") {
      return yield* cli
        .request(defaultServer, "/api/bottega/devices", {
          bearer,
          body: { requests: command.requests },
        })
        .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Approved)), Effect.mapError(accountError));
    }
    const disconnect = command.action === "disconnectManager";
    const response = yield* cli
      .request(defaultServer, disconnect ? "/api/bottega/disconnect" : "/api/bottega/status", {
        bearer,
        body: {},
      })
      .pipe(Effect.result);
    if (response._tag === "Failure") {
      if (response.failure.stage !== "account") return yield* accountError();
      yield* forget;
      return {};
    }
    if (disconnect) {
      yield* forget;
      return {};
    }
    const status = yield* decodeStatus(response.success).pipe(Effect.mapError(accountError));
    if (status.id !== id) return yield* accountError();
    return "pending" in status ? pending(id) : { manager: status };
  }, lock.withPermits(1));
});
