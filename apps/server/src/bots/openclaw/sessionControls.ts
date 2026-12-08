import {
  openClawAllows,
  type OpenClawControlsInput,
  type OpenClawSessionControls,
  type OpenClawSetSession,
  type OpenClawSetSessionResult,
} from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import { mapGatewayError } from "./gateway.ts";
import { flag, integer, invalid, read, scopedKey, text, type GatewayRequest } from "./wire.ts";

const Level = Schema.Struct({ id: Schema.String, label: Schema.optional(Schema.String) });
const ModelFacts = {
  model: text,
  modelProvider: text,
  thinkingDefault: text,
  thinkingLevels: Schema.optional(Schema.Array(Level)),
  thinkingOptions: Schema.optional(Schema.Array(Schema.String)),
  contextTokens: integer,
};
const Defaults = Schema.Struct(ModelFacts);
const DefaultsPage = Schema.Struct({ defaults: Schema.optional(Defaults) });
const Session = Schema.Struct({
  ...ModelFacts,
  key: Schema.String,
  agentId: text,
  sessionId: text,
  modelOverrideSource: text,
  thinkingLevel: text,
  runtimeSelectionLocked: flag,
  modelSelectionLocked: flag,
  totalTokens: integer,
  totalTokensFresh: flag,
  hasActiveRun: flag,
  activeRunIds: Schema.optional(Schema.Array(Schema.String)),
});
const Described = Schema.Struct({ session: Schema.NullOr(Session) });
const History = Schema.Struct({
  sessionKey: Schema.String,
  sessionId: text,
  defaults: Schema.optional(Defaults),
  sessionInfo: Schema.optional(Schema.NullOr(Session)),
  inFlightRun: Schema.optional(Schema.NullOr(Schema.Struct({ runId: Schema.String }))),
});
const Catalog = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      provider: Schema.String,
      id: Schema.String,
      name: text,
      reasoning: flag,
      thinkingLevels: ModelFacts.thinkingLevels,
      thinkingOptions: ModelFacts.thinkingOptions,
    }),
  ),
});
const Ok = Schema.Struct({ ok: Schema.Literal(true) });
const Created = Schema.Struct({
  ok: Schema.Literal(true),
  key: Schema.String,
  sessionId: Schema.String,
});
const Patched = Schema.Struct({ ok: Schema.Literal(true), key: Schema.String });
const Compacted = Schema.Struct({
  ok: Schema.Boolean,
  key: Schema.String,
  compacted: Schema.Boolean,
  reason: text,
});
const decodeCompaction = Schema.decodeUnknownOption(Compacted);
const qualifyModel = (provider: string | null | undefined, model: string | null | undefined) =>
  model && provider && !model.startsWith(provider + "/") ? provider + "/" + model : (model ?? null);
const currentModel = (info: typeof Defaults.Type | null | undefined) =>
  qualifyModel(info?.modelProvider, info?.model);
const levelChoices = (
  source: Pick<typeof Defaults.Type, "thinkingLevels" | "thinkingOptions"> | null | undefined,
) =>
  source?.thinkingLevels?.map(({ id, label }) => ({ id, label: label || id })) ??
  source?.thinkingOptions?.map((id) => ({ id, label: id }));
const isActive = (session: typeof Session.Type | null) =>
  !!(session?.hasActiveRun || session?.activeRunIds?.length);
const generalRead = (scopes: readonly string[]) =>
  scopes.some((s) => s === "operator.read" || s === "operator.write" || s === "operator.admin");

export function sessionModelSettings(
  session: typeof Session.Type | null,
  defaults: typeof Defaults.Type | undefined,
  entry?: {
    readonly reasoning?: boolean | null | undefined;
    readonly levels: readonly { id: string; label: string }[];
  },
) {
  const agentModel = currentModel(defaults);
  const selected = currentModel(session);
  const model = selected ?? agentModel;
  const sameModel =
    !selected || (agentModel ? selected === agentModel : !session?.modelOverrideSource);
  const source = session?.modelOverrideSource;
  const modelSource =
    source === undefined && selected && agentModel && !sameModel ? "session" : (source ?? null);
  const options =
    entry?.reasoning === false
      ? []
      : (levelChoices(session) ??
        (sameModel ? levelChoices(defaults) : undefined) ??
        entry?.levels ??
        []);
  return {
    model,
    agentModel,
    modelSource,
    effort:
      entry?.reasoning === false
        ? null
        : (session?.thinkingLevel ??
          session?.thinkingDefault ??
          (sameModel ? defaults?.thinkingDefault : null) ??
          null),
    effortOverridden: !!session?.thinkingLevel,
    levels: options.some((option) => option.id !== "off") ? options : [],
    usedTokens: session?.totalTokensFresh === false ? null : (session?.totalTokens ?? null),
    contextTokens: session?.contextTokens ?? (sameModel ? defaults?.contextTokens : null) ?? null,
  };
}

export function makeSessionControls(
  request: GatewayRequest,
  scopes: () => readonly string[],
  supports: (method: string) => boolean,
) {
  async function describe(agentId: string, key: string) {
    scopedKey(agentId, key);
    const result = read(Described, await request("sessions.describe", { key, agentId })).session;
    if (result && (result.key !== key || (result.agentId && result.agentId !== agentId)))
      throw invalid("conflict");
    return result;
  }
  // An empty Main has no stored session yet. chat.history still verifies the target and returns its model.
  async function sessionFacts(agentId: string, key: string | undefined) {
    if (!key) return { session: null, defaults: undefined };
    scopedKey(agentId, key);
    const existing = supports("sessions.describe") ? await describe(agentId, key) : null;
    if (existing || !supports("chat.history")) return { session: existing, defaults: undefined };
    const h = read(
      History,
      await request("chat.history", {
        agentId,
        sessionKey: key,
        limit: 1,
        maxBytes: 1024,
        maxChars: 1,
      }),
    );
    if (
      h.sessionKey !== key ||
      (h.sessionInfo &&
        (h.sessionInfo.key !== key ||
          (h.sessionInfo.agentId && h.sessionInfo.agentId !== agentId) ||
          (h.sessionInfo.sessionId && h.sessionId && h.sessionInfo.sessionId !== h.sessionId)))
    )
      throw invalid("conflict");
    return {
      session:
        h.sessionInfo || h.sessionId
          ? {
              ...h.sessionInfo,
              key,
              sessionId: h.sessionInfo?.sessionId ?? h.sessionId ?? null,
              ...(h.inFlightRun ? { hasActiveRun: true } : {}),
            }
          : null,
      defaults: h.defaults,
    };
  }
  async function agentDefaults(agentId: string) {
    if (!supports("sessions.list") || !generalRead(scopes())) return undefined;
    try {
      // The Gateway scopes these defaults to agentId even when the agent has zero sessions.
      return read(DefaultsPage, await request("sessions.list", { agentId, limit: 1 })).defaults;
    } catch (error) {
      const reason = mapGatewayError(error).reason;
      if (reason === "forbidden" || reason === "unsupported") return undefined;
      throw error;
    }
  }
  async function catalog(agentId: string, sessionKey: string | undefined) {
    if (
      !supports("models.list") ||
      !openClawAllows(scopes(), "chat") ||
      (!sessionKey && !generalRead(scopes()))
    )
      return [];
    try {
      const result = read(
        Catalog,
        await request("models.list", { agentId, ...(sessionKey && { sessionKey }) }),
      );
      return result.models.map((model) => ({
        id: qualifyModel(model.provider, model.id) ?? model.id,
        name: model.name || model.id,
        reasoning: model.reasoning,
        levels: model.reasoning === false ? [] : (levelChoices(model) ?? []),
      }));
    } catch (error) {
      const reason = mapGatewayError(error).reason;
      if (reason === "forbidden" || reason === "unsupported") return [];
      throw error;
    }
  }
  async function controls(
    input: typeof OpenClawControlsInput.Type,
  ): Promise<typeof OpenClawSessionControls.Type> {
    if (!openClawAllows(scopes(), "read")) throw invalid("forbidden");
    const facts = await sessionFacts(input.agentId, input.sessionKey);
    const session = facts.session;
    const locked = !!(session?.runtimeSelectionLocked || session?.modelSelectionLocked);
    const [defaultsPage, models] = await Promise.all([
      agentDefaults(input.agentId),
      input.includeModels && !locked ? catalog(input.agentId, input.sessionKey) : [],
    ]);
    const defaults = defaultsPage ?? facts.defaults;
    const selected = currentModel(session) ?? currentModel(defaults);
    const setting = sessionModelSettings(
      session,
      defaults,
      models.find((item) => item.id === selected),
    );
    const active = isActive(session);
    const canSet =
      !!input.sessionKey &&
      !locked &&
      (supports("sessions.describe") || supports("chat.history")) &&
      supports("sessions.patch") &&
      (!!session?.sessionId || supports("sessions.create")) &&
      openClawAllows(scopes(), "chat");
    return {
      sessionId: session?.sessionId ?? null,
      ...setting,
      models: models.map(({ id, name, levels }) => ({ id, name, levels })),
      active,
      locked,
      canSet,
      canCompact:
        !!session?.sessionId &&
        !active &&
        supports("sessions.compact") &&
        openClawAllows(scopes(), "admin"),
      canSetDefault: supports("agents.update") && openClawAllows(scopes(), "admin"),
    };
  }
  async function compact(
    input: typeof OpenClawSetSession.Type,
  ): Promise<typeof OpenClawSetSessionResult.Type> {
    const { agentId, sessionKey: key, sessionId } = input;
    if (!sessionId || !openClawAllows(scopes(), "admin")) throw invalid("forbidden");
    let raw: unknown;
    try {
      raw = await request("sessions.compact", { agentId, key, expectedSessionId: sessionId });
    } catch (error) {
      if (mapGatewayError(error).reason !== "unsupported") throw error;
      // Legacy Gateways pin the incarnation at native RPC admission, after this final key/SID check.
      const { session } = await sessionFacts(agentId, key);
      if (session?.sessionId !== sessionId || isActive(session)) throw invalid("conflict");
      raw = await request("sessions.compact", { agentId, key });
    }
    const decoded = decodeCompaction(raw);
    if (Option.isNone(decoded)) throw invalid("unknown_delivery");
    const result = decoded.value;
    if (result.key !== key) throw invalid("conflict");
    return {
      kind: "compact",
      compacted: result.ok && result.compacted,
      reason: result.reason?.slice(0, 512) ?? null,
    };
  }
  async function setSession(
    input: typeof OpenClawSetSession.Type,
  ): Promise<typeof OpenClawSetSessionResult.Type> {
    const { agentId, sessionKey: key, change } = input;
    const current = await controls(input);
    if (current.sessionId !== input.sessionId) throw invalid("conflict");
    if (change.kind === "agentModel") {
      if (!current.canSetDefault) throw invalid("forbidden");
      if (!change.value) throw invalid("invalid");
      read(Ok, await request("agents.update", { agentId, model: change.value }));
      return { kind: "updated" };
    }
    if (change.kind === "compact") {
      if (current.active) throw invalid("conflict");
      if (!current.canCompact) throw invalid("forbidden");
      return compact(input);
    }
    if (!current.canSet) throw invalid("forbidden");
    if (
      change.kind === "effort" &&
      change.value &&
      !current.levels.some((level) => level.id === change.value)
    )
      throw invalid("unsupported");
    let expectedSessionId = current.sessionId;
    if (!expectedSessionId) {
      const created = read(Created, await request("sessions.create", { agentId, key }));
      if (created.key !== key) throw invalid("conflict");
      expectedSessionId = created.sessionId;
    }
    const result = read(
      Patched,
      await request("sessions.patch", {
        key,
        agentId,
        expectedSessionId,
        ...(change.kind === "model" ? { model: change.value } : { thinkingLevel: change.value }),
      }),
    );
    if (result.key !== key) throw invalid("conflict");
    return { kind: "updated" };
  }
  return { controls, setSession };
}
