import { OpenClawError } from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export type GatewayRequest = (method: string, params: Record<string, unknown>) => Promise<unknown>;
export const invalid = (reason: OpenClawError["reason"]) => new OpenClawError({ reason });

export function read<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  input: unknown,
): S["Type"] {
  const result = Schema.decodeUnknownOption(schema)(input);
  if (Option.isNone(result)) throw invalid("unsupported");
  return result.value;
}

export const text = Schema.optional(Schema.NullOr(Schema.String));
export const integer = Schema.optional(Schema.NullOr(Schema.Int));
export const flag = Schema.optional(Schema.NullOr(Schema.Boolean));

export const Roster = Schema.Struct({
  defaultId: Schema.String,
  mainKey: Schema.String,
  scope: Schema.optional(Schema.Literals(["per-sender", "global"])),
  agents: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: text,
      identity: Schema.optional(
        Schema.Struct({ name: text, avatar: text, avatarUrl: text, emoji: text }),
      ),
    }),
  ),
});

export function readRoster(request: GatewayRequest) {
  return request("agents.list", {}).then((result) => read(Roster, result));
}

export function scopedKey(agentId: string, sessionKey: string) {
  if (sessionKey.startsWith("agent:") && sessionKey.split(":", 3)[1] !== agentId)
    throw invalid("invalid");
}
