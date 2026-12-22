import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import { injectBotOrigin } from "./botOriginHook.js";

const chatKey = `agent:main:t3-chat-${"a".repeat(64)}`;
const projectKey = `agent:main:t3-project-${"b".repeat(64)}`;
const groupKey = `agent:main:t3:group:${"c".repeat(64)}`;

NodeTest.test("injects host-authoritative botOrigin for Bottega launch and send tools", () => {
  for (const toolName of [
    "bottega_thread_launch",
    "bottega__bottega_thread_launch",
    "mcp__bottega__bottega_thread_send",
    "bottega.bottegaThreadLaunch",
    "bottega/bottegaThreadSend",
    "t3_thread_launch",
    "t3code__t3_thread_launch",
    "mcp__t3code__t3_thread_send",
    "t3code__bottega_thread_launch",
    "mcp__t3code__bottega_thread_send",
    "t3code.t3ThreadLaunch",
    "bottega/t3ThreadSend",
  ]) {
    const result = injectBotOrigin(
      { toolName, params: { title: "Demo", message: "Run task" } },
      { agentId: "main", sessionKey: chatKey },
    );
    NodeAssert.deepEqual(result, {
      params: {
        title: "Demo",
        message: "Run task",
        botOrigin: { agentId: "main", sessionKey: chatKey },
      },
    });
  }

  NodeAssert.deepEqual(
    injectBotOrigin(
      { toolName: "bottega_thread_launch", params: { title: "Project" } },
      { agentId: "main", sessionKey: projectKey },
    ),
    {
      params: {
        title: "Project",
        botOrigin: { agentId: "main", sessionKey: projectKey },
      },
    },
  );

  NodeAssert.deepEqual(
    injectBotOrigin(
      { toolName: "bottega_thread_launch", params: { title: "Room task" } },
      { agentId: "main", sessionKey: groupKey },
    ),
    {
      params: {
        title: "Room task",
        botOrigin: { agentId: "main", sessionKey: groupKey },
      },
    },
  );
});

NodeTest.test("overwrites model-supplied botOrigin with host session context", () => {
  const result = injectBotOrigin(
    {
      toolName: "bottega_thread_send",
      params: {
        threadId: "thread-1",
        message: "Follow up",
        botOrigin: { agentId: "other", sessionKey: "agent:other:main" },
      },
    },
    { agentId: "main", sessionKey: "agent:main:main" },
  );
  NodeAssert.deepEqual(result?.params?.botOrigin, {
    agentId: "main",
    sessionKey: "agent:main:main",
  });
});

NodeTest.test("skips malformed room keys, internal OpenClaw sessions, and unrelated tools", () => {
  for (const [toolName, ctx] of [
    ["exec", { agentId: "main", sessionKey: chatKey }],
    ["bottega_thread_read", { agentId: "main", sessionKey: chatKey }],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "agent:main:t3:group:not-hex" }],
    [
      "bottega_thread_launch",
      { agentId: "main", sessionKey: `agent:main:t3:group:${"C".repeat(64)}` },
    ],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "agent:main:cron:job-1" }],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "agent:main:subagent:sub-1" }],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "agent:main:hook:abc" }],
    [
      "bottega_thread_launch",
      { agentId: "main", sessionKey: `agent:main:t3-skills-${"d".repeat(64)}` },
    ],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "agent:other:main" }],
    ["bottega_thread_launch", { agentId: "main", sessionKey: "" }],
  ]) {
    NodeAssert.equal(injectBotOrigin({ toolName, params: { title: "Skip" } }, ctx), undefined);
  }
});
