import type { NotificationResponse } from "expo-notifications";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { consumeLastAgentNotificationResponse } from "./notificationResponseConsumer";

import {
  extractAgentNotificationDeepLink,
  notificationTargetsScreen,
  routeAgentNotificationResponseOnce,
  threadDeepLinkOnScreen,
} from "./notificationPayload";

function responseWithData(data: Record<string, unknown>, identifier = "notification-1") {
  return {
    notification: {
      request: {
        identifier,
        content: {
          data,
        },
      },
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("consumeLastAgentNotificationResponse", () => {
  it("reports routing failures before clearing the response", async () => {
    const cause = new Error("notification routing unavailable");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = responseWithData({}, "notification-route") as NotificationResponse;
    const clearLastResponse = vi.fn(() => Promise.resolve());

    await consumeLastAgentNotificationResponse({
      getLastResponse: () => Promise.resolve(response),
      clearLastResponse,
      handleResponse: () => {
        throw cause;
      },
    });

    expect(clearLastResponse).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({
        _tag: "NotificationNavigationError",
        operation: "route",
        notificationId: "notification-route",
      }),
    );
  });
});

it("opens and suppresses new alert targets only on their matching screens", () => {
  const cases = [
    [{ kind: "agent.notification", environmentId: "Mac A", threadId: "t" }, "/threads/Mac%20A/t"],
    [{ kind: "thread.notification", environmentId: "Mac A", threadId: "t" }, "/threads/Mac%20A/t"],
    [
      { kind: "collaboration.room", environmentId: "Mac A", roomId: "r" },
      "/openclaw/Mac%20A/room?roomId=r",
    ],
    [
      {
        kind: "openclaw.attention",
        environmentId: "Mac A",
        bindingId: "gateway",
        agentId: "agent",
        sessionKey: "agent:main",
      },
      "/openclaw/Mac%20A/chat?bindingId=gateway&agentId=agent&sessionKey=agent%3Amain",
    ],
    [{ kind: "usage.limit", environmentId: "Mac A" }, "/settings/usage"],
  ] as const;
  for (const [data, link] of cases) {
    const response = responseWithData(data);
    expect(extractAgentNotificationDeepLink(response)).toBe(link);
    expect(notificationTargetsScreen(response, link)).toBe(true);
    expect(notificationTargetsScreen(response, "/threads/another/other")).toBe(false);
  }
});

describe("extractAgentNotificationDeepLink", () => {
  it("opens the exact bot item from a notification on both warm and cold navigation", () => {
    const link = "/bots/build%20host/review/item-42";
    expect(
      extractAgentNotificationDeepLink(
        responseWithData({ deepLink: link, environmentId: "another", threadId: "other" }),
      ),
    ).toBe(link);
    expect(threadDeepLinkOnScreen(link)).toBe(link);
    for (const invalid of [
      "/bots/env/%2e%2e/item",
      "/bots/env/bot/item?other=1",
      "/bots/env/bot/a%2Fb",
      "/bots/env/bot/",
    ]) {
      expect(extractAgentNotificationDeepLink(responseWithData({ deepLink: invalid }))).toBeNull();
    }
  });

  it("opens the native bot's home and only quiets that conversation in its own environment", () => {
    const notification = responseWithData({
      kind: "bot.message",
      environmentId: "Mac A",
      target: { kind: "bot", botId: "review", threadId: "bot-home:review" },
    });
    expect(extractAgentNotificationDeepLink(notification)).toBe(
      "/threads/Mac%20A/bot-home%3Areview?botId=review",
    );
    expect(
      notificationTargetsScreen(notification, "/threads/Mac%20A/bot-home:review?botId=review"),
    ).toBe(true);
    expect(
      notificationTargetsScreen(notification, "/threads/Mac%20B/bot-home:review?botId=review"),
    ).toBe(false);
    expect(notificationTargetsScreen(notification, "/threads/Mac%20A/subchat?botId=review")).toBe(
      false,
    );
  });

  it("opens a custom OpenClaw main key and keeps other sessions and bindings audible", () => {
    const notification = responseWithData({
      kind: "bot.message",
      environmentId: "Mac A",
      target: {
        kind: "openclaw",
        bindingId: "gateway",
        agentId: "review",
        sessionKey: "agent:review:topic/a+b",
      },
    });
    const chat =
      "/openclaw/Mac%20A/chat?bindingId=gateway&agentId=review&sessionKey=agent%3Areview%3Atopic%2Fa%2Bb";
    expect(extractAgentNotificationDeepLink(notification)).toBe(chat);
    expect(
      notificationTargetsScreen(
        notification,
        "/openclaw/Mac%20A/chat?title=Main&sessionKey=agent%3Areview%3Atopic%2Fa%2Bb&agentId=review&bindingId=gateway",
      ),
    ).toBe(true);
    expect(
      notificationTargetsScreen(
        notification,
        "/openclaw/Mac%20A/agent?bindingId=gateway&agentId=review",
      ),
    ).toBe(true);
    for (const other of [
      chat.replace("gateway", "other"),
      chat.replace("Mac%20A", "Mac%20B"),
      chat.replace("topic", "history"),
      "/openclaw/Mac%20A/room?roomId=review",
    ]) {
      expect(notificationTargetsScreen(notification, other)).toBe(false);
    }
    const ids = new Set<string>();
    const paths: string[] = [];
    for (let i = 0; i < 2; i++)
      routeAgentNotificationResponseOnce({
        handledResponseIds: ids,
        response: notification,
        navigate: (path) => paths.push(path),
      });
    expect(paths).toEqual([chat]);
  });

  it("ignores an invalid structured target even when it contains an unrelated fallback thread", () => {
    for (const target of [
      { kind: "bot", threadId: "..", botId: "ok" },
      { kind: "openclaw", agentId: "bot" },
    ]) {
      const notification = responseWithData({
        kind: "bot.message",
        environmentId: "env",
        target,
        threadId: "unrelated",
        deepLink: "/threads/env/unrelated",
      });
      expect(extractAgentNotificationDeepLink(notification)).toBeNull();
    }
  });

  it("uses explicit deep links from APNs payload data", () => {
    expect(
      extractAgentNotificationDeepLink(
        responseWithData({
          deepLink: "/threads/env/thread",
          environmentId: "ignored",
          threadId: "ignored",
        }),
      ),
    ).toBe("/threads/env/thread");
  });

  it("falls back to the thread route from environment and thread ids", () => {
    expect(
      extractAgentNotificationDeepLink(
        responseWithData({
          environmentId: "env 1",
          threadId: "thread/2",
        }),
      ),
    ).toBe("/threads/env%201/thread%2F2");
  });

  it("falls back to ids when explicit deep link is not an agent thread route", () => {
    expect(
      extractAgentNotificationDeepLink(
        responseWithData({
          deepLink: "/",
          environmentId: "env",
          threadId: "thread",
        }),
      ),
    ).toBe("/threads/env/thread");
  });

  it("ignores malformed or external links", () => {
    expect(
      extractAgentNotificationDeepLink(responseWithData({ deepLink: "https://example.com" })),
    ).toBeNull();
    expect(
      extractAgentNotificationDeepLink(responseWithData({ deepLink: "/settings" })),
    ).toBeNull();
    expect(
      extractAgentNotificationDeepLink(responseWithData({ deepLink: "//example.com" })),
    ).toBeNull();
    expect(
      extractAgentNotificationDeepLink(responseWithData({ deepLink: "/threads/env/thread?x=1" })),
    ).toBeNull();
    expect(extractAgentNotificationDeepLink({})).toBeNull();
  });
});

describe("routeAgentNotificationResponseOnce", () => {
  it("retries a failed initial response and deduplicates it after navigation succeeds", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = responseWithData({ deepLink: "/threads/env/thread" }) as NotificationResponse;
    const handledResponseIds = new Set<string>();
    const navigate = vi.fn().mockImplementationOnce(() => {
      throw new Error("navigation not ready");
    });
    const clearLastResponse = vi.fn(() => Promise.resolve());
    const consume = () =>
      consumeLastAgentNotificationResponse({
        getLastResponse: () => Promise.resolve(response),
        clearLastResponse,
        handleResponse: (response) =>
          routeAgentNotificationResponseOnce({ handledResponseIds, response, navigate }),
      });

    await consume();
    expect(handledResponseIds.size).toBe(0);
    expect(clearLastResponse).not.toHaveBeenCalled();

    await consume();
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenLastCalledWith("/threads/env/thread");
    expect(clearLastResponse).toHaveBeenCalledOnce();

    routeAgentNotificationResponseOnce({ handledResponseIds, response, navigate });
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("discards malformed destination ids without leaving the response pending", async () => {
    const response = responseWithData({
      environmentId: "env",
      threadId: "\ud800",
    }) as NotificationResponse;
    const handledResponseIds = new Set<string>();
    const navigate = vi.fn();
    const clearLastResponse = vi.fn(() => Promise.resolve());

    await consumeLastAgentNotificationResponse({
      getLastResponse: () => Promise.resolve(response),
      clearLastResponse,
      handleResponse: (response) =>
        routeAgentNotificationResponseOnce({ handledResponseIds, response, navigate }),
    });

    expect(navigate).not.toHaveBeenCalled();
    expect(clearLastResponse).toHaveBeenCalledOnce();
    expect(handledResponseIds.has("notification-1")).toBe(true);
  });

  it("does not navigate twice when the initial and listener responses refer to one notification", () => {
    const handledResponseIds = new Set<string>();
    const navigations: Array<string> = [];
    const response = responseWithData({
      environmentId: "env",
      threadId: "thread",
    });

    routeAgentNotificationResponseOnce({
      handledResponseIds,
      response,
      navigate: (deepLink) => navigations.push(deepLink),
    });
    routeAgentNotificationResponseOnce({
      handledResponseIds,
      response,
      navigate: (deepLink) => navigations.push(deepLink),
    });

    expect(navigations).toEqual(["/threads/env/thread"]);
  });
});
