import { EnvironmentId } from "@renaissancemind/contracts";
import { expect, it } from "vite-plus/test";
import {
  botLinkHref,
  botLinkSearch,
  formatBotLink,
  parseBotLinkHref,
  resolveBotLink,
} from "./botLinks.ts";

const sender = EnvironmentId.make("sender");
const host = EnvironmentId.make("host");
const bot = { environmentId: host, agentId: "main", bindingId: "gateway" };
const chat = {
  ...bot,
  view: "chat",
  sessionKey: `agent:main:t3-project-${"e".repeat(64)}`,
} as const;

it("carries the same assistant, conversation or room into native and web routes", () => {
  for (const link of [
    { ...bot, view: "agent" },
    chat,
    { ...chat, sessionKey: "agent:main:notes%2F中文+(&)" },
    { view: "room", environmentId: host, roomId: "r-1" },
  ] as const) {
    const href = botLinkHref(link);
    expect(parseBotLinkHref(href)).toEqual(link);
    expect(formatBotLink(link, "[Review](x)\n[other]")).toMatch(
      /^\[[^[\]\n]*\]\(bottega:\/\/openclaw\/host\//,
    );
    const search = new URLSearchParams(botLinkSearch(link));
    expect(parseBotLinkHref(`bottega://app/#/bots?${search}`)).toEqual(link);
  }
});

it("repairs a legacy sender address only for a unique matching Gateway", () => {
  const old = `http://127.0.0.1:3773/bots?env=sender&claw=gateway&agent=main&conversation=${encodeURIComponent(chat.sessionKey)}`;
  const parsed = parseBotLinkHref(old)!;
  expect(parsed).toEqual({ ...chat, environmentId: sender });
  const bindings = new Map([[host, bot.bindingId]]);
  expect(resolveBotLink(parsed, bindings)).toEqual(chat);
  bindings.set(EnvironmentId.make("another-machine"), bot.bindingId);
  expect(resolveBotLink(parsed, bindings)).toEqual(parsed);
  expect(resolveBotLink(chat, bindings)).toEqual(chat);
});

it("recognizes legacy group keys without turning other sites or invalid targets into cards", () => {
  const roomId = "a".repeat(64);
  const base = "http://localhost:3773/bots?env=host&claw=gateway&agent=main&conversation=";
  expect(parseBotLinkHref(base + "agent:main:t3:group:" + roomId)).toEqual({
    view: "room",
    environmentId: host,
    roomId,
  });
  for (const invalid of [
    base + "agent:other:main",
    base + "agent:main:t3:group:invalid",
    "https://example.org/bots?env=host&room=123",
    "http://localhost.example.com/bots?env=host&room=123",
    "bottega://openclaw/host/chat?agentId=main",
    "bottega://openclaw/%FF/room?roomId=abc",
    "bottega://openclaw/host/room?roomId=%0A",
    "bottega://pair?url=http://localhost/bots?env=host&room=123",
  ])
    expect(parseBotLinkHref(invalid)).toBeNull();
});
