// @effect-diagnostics nodeBuiltinImport:off -- APNs grouping and collapse IDs must fit in 64 bytes.
import * as NodeCrypto from "node:crypto";
import {
  PRIVATE_PUSH_APNS_PAYLOAD_BYTES,
  type EnvironmentId,
  type PrivateBotNotificationData,
  type PrivateBotPushAvatar,
  type PrivateBotPushTarget,
} from "@renaissancemind/contracts";

export interface BotMainMessage {
  readonly target: PrivateBotPushTarget;
  readonly messageId: string;
  readonly title: string;
  readonly text: string;
  readonly avatar?: PrivateBotPushAvatar;
  readonly createdAt: number;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function clip(value: string, count: number, bytes: number) {
  let result = "";
  let used = 0;
  let length = 0;
  for (const { segment } of graphemes.segment(value)) {
    used += Buffer.byteLength(segment);
    if (++length > count || used > bytes) return result.trimEnd() + "…";
    result += segment;
  }
  return result;
}

function digest(parts: readonly string[]) {
  return NodeCrypto.createHash("sha256").update(JSON.stringify(parts)).digest("base64url");
}

const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

function fitAlertText(text: string, bytes: number) {
  if (jsonBytes(text) - 2 <= bytes) return text;
  if (bytes < 3) return "";
  let result = "";
  let used = 3;
  for (const { segment } of graphemes.segment(text)) {
    used += jsonBytes(segment) - 2;
    if (used > bytes) break;
    result += segment;
  }
  return result.trimEnd() + "…";
}

export function botMessageNotification(environmentId: EnvironmentId, message: BotMainMessage) {
  const { target } = message;
  const sender =
    target.kind === "bot"
      ? [environmentId, target.kind, target.botId]
      : [environmentId, target.kind, target.bindingId, target.agentId];
  const conversation = target.kind === "bot" ? target.threadId : target.sessionKey;
  const key = digest([...sender, conversation, message.messageId]);
  const title = clip(message.title.trim().replace(/\s+/gu, " "), 64, 192);
  const plain = message.text
    .slice(0, 8000)
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/gu, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|```[^\n]*$)/gmu, "")
    .replace(/(\*\*|__|~~|`)([^\n]+?)\1/gu, "$2")
    .replace(/\s+/gu, " ")
    .trim();
  const body = clip(plain, 140, 640);
  if (!title || !body) return null;
  const data: PrivateBotNotificationData = { kind: "bot.message", environmentId, target };
  const alert = { title, body };
  const payload = {
    aps: {
      alert,
      sound: "default",
      "thread-id": digest(sender),
      "mutable-content": 1,
    },
    // Expo Notifications extracts content.data from this APNs userInfo field on iOS.
    body: data,
    botMessageKey: key,
    botAvatar: message.avatar ?? { kind: "none" as const },
  };
  if (jsonBytes(payload) > PRIVATE_PUSH_APNS_PAYLOAD_BYTES) {
    payload.botAvatar = { kind: "none" };
    if (jsonBytes(payload) > PRIVATE_PUSH_APNS_PAYLOAD_BYTES) {
      alert.title = "";
      alert.body = "";
      const available = PRIVATE_PUSH_APNS_PAYLOAD_BYTES - jsonBytes(payload);
      alert.title = fitAlertText(title, Math.min(available - 3, Math.floor(available / 2)));
      alert.body = fitAlertText(body, available - (jsonBytes(alert.title) - 2));
      if (!alert.title || !alert.body) return null;
    }
  }
  return { key, payload };
}
