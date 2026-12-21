import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import type { McpInvocationScope } from "../../McpInvocationContext.ts";
import type { Caller } from "../../threadAccess.ts";
import { requireOpenClawProjectThread } from "./handlers.ts";

const threadId = ThreadId.make("thread:openclaw-project");
const modes = { runtimeMode: "full-access", interactionMode: "default" } as const;
const thread = liveThreadShell(threadId, modes);
const scope: McpInvocationScope = {
  environmentId: EnvironmentId.make("openclaw"),
  thread: {
    threadId,
    providerSessionId: "provider-session",
    providerInstanceId: thread.providerInstanceId,
  },
  requestNamespace: "provider-session",
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 0,
};
const context = { scope, caller: thread, limits: modes };
const client = { sessionId: "remote-client", label: "Remote", access: "full-access" } as const;
const fullAccessLinked = {
  ...thread,
  linkOrigin: { sessionId: "remote", label: "Peer", access: "full-access" as const },
};
const fencedLinked = {
  ...thread,
  linkOrigin: { sessionId: "remote-fenced", label: "Peer", access: "auto" as const },
};

it.effect(
  "binds OpenClaw project authority to full-access threads while fencing restricted peer links",
  () =>
    Effect.gen(function* () {
      expect((yield* requireOpenClawProjectThread(context)).id).toBe(threadId);
      expect(
        (yield* requireOpenClawProjectThread({ ...context, caller: fullAccessLinked })).id,
      ).toBe(threadId);
      const refused: Array<Pick<Caller, "caller" | "scope" | "limits">> = [
        { ...context, caller: undefined, scope: { ...scope, thread: undefined, client } },
        { ...context, scope: { ...scope, client } },
        { ...context, caller: fencedLinked },
        { ...context, scope: { ...scope, runtimeModeCeiling: "auto" } },
        { ...context, limits: { ...modes, interactionMode: "plan" } },
        ...(["approval-required", "auto-accept-edits", "auto"] as const).map((runtimeMode) => ({
          ...context,
          limits: { ...modes, runtimeMode },
        })),
        { ...context, caller: { ...thread, activeRunId: null } },
        {
          ...context,
          caller: { ...thread, archivedAt: DateTime.makeUnsafe("2026-12-05T00:00:00Z") },
        },
        {
          ...context,
          caller: { ...thread, deletedAt: DateTime.makeUnsafe("2026-12-05T00:00:00Z") },
        },
        {
          ...context,
          scope: {
            ...scope,
            thread: { ...scope.thread!, providerInstanceId: ProviderInstanceId.make("other") },
          },
        },
        { ...context, caller: liveThreadShell(ThreadId.make("unrelated"), modes) },
      ];
      for (const input of refused) {
        const failure = yield* requireOpenClawProjectThread(input).pipe(Effect.flip);
        expect(["capability_denied", "parent_not_active"]).toContain(failure.code);
      }
    }),
);
