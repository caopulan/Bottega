import {
  openClawAllows,
  type OpenClawAgentAvatar,
  type OpenClawConfigure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { makeConversations, type ChatInputHost } from "./conversations.ts";
import { makeSessionControls } from "./sessionControls.ts";
import { makeManagement } from "./management.ts";
import { invalid, read, readRoster, text, type GatewayRequest } from "./wire.ts";
import { mapGatewayError } from "./gateway.ts";

const CreatedAgent = Schema.Struct({ ok: Schema.Literal(true), agentId: Schema.String });
const AgentIdentity = Schema.Struct({ agentId: Schema.String, avatar: text, emoji: text });

function identityAvatar(
  ...values: ReadonlyArray<string | null | undefined>
): OpenClawAgentAvatar | undefined {
  for (const value of values) {
    const avatar = value?.trim();
    if (!avatar) continue;
    if (
      avatar.length <= 2_800_000 &&
      /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[a-z0-9+/=]+$/i.test(avatar)
    )
      return { kind: "image", url: avatar };
    const url = URL.parse(avatar);
    if (
      url &&
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return { kind: "image", url: url.href };
    if (avatar.length <= 16 && !/[.\\/:\s]/.test(avatar)) return { kind: "text", text: avatar };
  }
  return undefined;
}

export { openClawChatEvent, openClawSessionKey } from "./conversations.ts";

export function makeOpenClawOperations(
  request: GatewayRequest,
  scopes: () => readonly string[],
  inputHost?: ChatInputHost,
) {
  async function agents(options?: { readonly avatars: boolean }) {
    const { agents, scope, mainKey } = await readRoster(request);
    return Promise.all(
      agents.map(async (a) => {
        let avatar: OpenClawAgentAvatar | undefined;
        if (options?.avatars) {
          try {
            const identity = read(
              AgentIdentity,
              await request("agent.identity.get", { agentId: a.id }),
            );
            if (identity.agentId !== a.id) throw invalid("conflict");
            avatar = identityAvatar(identity.avatar, identity.emoji);
          } catch (error) {
            if (!["unsupported", "missing", "forbidden"].includes(mapGatewayError(error).reason))
              throw error;
          }
          avatar ??= identityAvatar(a.identity?.avatarUrl, a.identity?.avatar, a.identity?.emoji);
        }
        return {
          id: a.id,
          name: a.identity?.name || a.name || a.id,
          mainSessionKey: scope === "global" ? "global" : `agent:${a.id}:${mainKey}`,
          ...(avatar ? { avatar } : {}),
        };
      }),
    );
  }
  const conversations = makeConversations(request, scopes, inputHost);
  async function createAgent(
    input: Extract<typeof OpenClawConfigure.Type, { kind: "createAgent" }>,
  ) {
    const result = read(
      CreatedAgent,
      await request("agents.create", {
        agentId: input.agentId,
        name: input.name ?? input.agentId,
        ...(input.emoji ? { emoji: input.emoji } : {}),
        ...(input.model ? { model: input.model } : {}),
      }),
    );
    if (result.agentId !== input.agentId) throw invalid("conflict");
  }
  const management = makeManagement(
    request,
    async (agentId, workspace) =>
      (
        await conversations.ensureSession({
          agentId,
          cwd: workspace,
          requestId: workspace,
          prefix: "skills",
        })
      ).sessionKey,
    () => openClawAllows(scopes(), "admin") && inputHost?.supports("config.get") === true,
  );
  const sessionControls = makeSessionControls(
    request,
    scopes,
    (method) => inputHost?.supports(method) === true,
  );
  return { agents, createAgent, ...sessionControls, ...conversations, ...management };
}
