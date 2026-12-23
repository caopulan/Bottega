import { OPENCLAW_TOOL_SECTIONS } from "@renaissancemind/client-runtime/openClawChat";
import { OpenClawAgentRef } from "@renaissancemind/contracts";
import * as Schema from "effect/Schema";

const target = {
  ...OpenClawAgentRef.fields,
  environmentId: Schema.String,
  viaEnvironmentId: Schema.optionalKey(Schema.String),
  panel: Schema.optionalKey(Schema.Literals(["chats", "tools", ...OPENCLAW_TOOL_SECTIONS])),
};
const agent = Schema.Struct({ ...target, view: Schema.Literals(["agent", "sessions"]) });
const chat = Schema.Struct({
  ...target,
  view: Schema.Literal("chat"),
  sessionKey: Schema.String,
  title: Schema.optionalKey(Schema.String),
});
const room = Schema.Struct({
  environmentId: Schema.String,
  viaEnvironmentId: Schema.optionalKey(Schema.String),
  view: Schema.Literal("room"),
  roomId: Schema.String,
  title: Schema.optionalKey(Schema.String),
});
export const OpenClawConversationLocation = Schema.Union([agent, chat, room]);
export type OpenClawWorkspaceParams =
  | typeof OpenClawConversationLocation.Type
  | { view: "gateway" | "new-agent"; environmentId: string }
  | { view: "new-room"; environmentId: string; projectId?: string };
export type OpenClawWorkspacePage =
  | Omit<typeof agent.Type, "environmentId">
  | Omit<typeof chat.Type, "environmentId">
  | Omit<typeof room.Type, "environmentId">
  | { view: "gateway" | "new-agent" }
  | { view: "new-room"; projectId?: string };
