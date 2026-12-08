import { EnvironmentId, PRIVATE_PUSH_APNS_PAYLOAD_BYTES } from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";
import { botMessageNotification, type BotMainMessage } from "./BotMainMessage.ts";

const environment = EnvironmentId.make("mac");
const message: BotMainMessage = {
  target: {
    kind: "openclaw",
    agentId: "main",
    bindingId: "gateway",
    sessionKey: "agent:main:main",
  },
  messageId: "message-1",
  title: "OpenClaw 🦊",
  text: "Ready now",
  avatar: { kind: "image", jpegBase64: "YWFh".repeat(600) },
  createdAt: 1,
};

it("ships an inline icon, stable correlation key and complete destination within Apple's byte limit", () => {
  const notification = botMessageNotification(environment, message);
  expect(notification?.payload.botAvatar).toEqual(message.avatar);
  expect(notification?.payload.botMessageKey).toBe(notification?.key);
  expect(notification?.payload.body.target).toEqual(message.target);
  expect(Buffer.byteLength(JSON.stringify(notification?.payload))).toBeLessThanOrEqual(
    PRIVATE_PUSH_APNS_PAYLOAD_BYTES,
  );
});

it("keeps the preview and destination ahead of artwork, including quoted and multibyte metadata", () => {
  const target = {
    ...message.target,
    kind: "openclaw" as const,
    bindingId: "gateway",
    agentId: "机器人".repeat(43),
    sessionKey: "对话".repeat(130),
  };
  const text = '你好🌍"'.repeat(100);
  const absent = botMessageNotification(environment, {
    ...message,
    target,
    text,
    avatar: { kind: "none" },
  });
  const output = botMessageNotification(environment, { ...message, target, text });
  expect(output).not.toBeNull();
  expect(output?.payload.botAvatar).toEqual({ kind: "none" });
  expect(output?.payload.aps.alert).toEqual(absent?.payload.aps.alert);
  expect(output?.payload.body.target).toEqual(target);
  expect(Buffer.byteLength(JSON.stringify(output?.payload))).toBeLessThanOrEqual(
    PRIVATE_PUSH_APNS_PAYLOAD_BYTES,
  );
});

it("shortens escaped alert text at grapheme boundaries only if needed and never sends a broken target", () => {
  const target = {
    kind: "openclaw" as const,
    bindingId: "g",
    agentId: "a",
    sessionKey: "画".repeat(1020),
  };
  const long = { ...message, title: "😊".repeat(48), text: "\u0000".repeat(120), target };
  const result = botMessageNotification(environment, long);
  expect(result?.payload.aps.alert.body).toMatch(/…$/);
  expect(result?.payload.aps.alert.title).not.toBe("");
  expect(result?.payload.body.target).toEqual(target);
  expect(Buffer.byteLength(JSON.stringify(result?.payload))).toBeLessThanOrEqual(
    PRIVATE_PUSH_APNS_PAYLOAD_BYTES,
  );
  expect(
    botMessageNotification(environment, {
      ...long,
      target: { ...target, sessionKey: "🌍".repeat(1200) },
    }),
  ).toBeNull();
});
