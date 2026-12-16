import {
  type EnvironmentId,
  OrchestratorMcpFailure,
  type RemoteSurfaceAction,
  type RemoteSurfaceError,
  RemoteSurfaceNotFoundError,
  RemoteSurfaceSessionId,
  type RemoteSurfaceTarget,
  type RemoteSurfaceToolActInput,
  RemoteSurfaceUnavailableError,
  type ThreadId,
} from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";

import * as SurfaceService from "../../../surfaces/SurfaceService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { SurfaceInspectToolkit, SurfaceStandardToolkit, SurfaceToolkit } from "./tools.ts";

const resolveTargetMachine = Effect.fn("SurfaceHandlers.resolveTargetMachine")(function* (
  surfaces: SurfaceService.SurfaceService["Service"],
  selector: string | undefined,
): Effect.fn.Return<
  {
    readonly targetEnvironmentId: EnvironmentId | undefined;
    readonly hopOverride: ReadonlyArray<EnvironmentId> | undefined;
  },
  RemoteSurfaceError
> {
  const trimmed = selector?.trim();
  if (!trimmed) {
    return { targetEnvironmentId: undefined, hopOverride: undefined };
  }
  const state = yield* surfaces.state;
  const lower = trimmed.toLowerCase();
  if (trimmed === state.environmentId || lower === "local" || lower === "this") {
    return { targetEnvironmentId: undefined, hopOverride: undefined };
  }
  const discovered = yield* surfaces.peers();
  const exactId = discovered.peers.find((peer) => peer.environmentId === trimmed);
  if (exactId) {
    return { targetEnvironmentId: exactId.environmentId, hopOverride: exactId.hopPath };
  }
  const exactLabels = discovered.peers.filter((peer) => peer.label.toLowerCase() === lower);
  if (exactLabels.length === 1) {
    const match = exactLabels[0]!;
    return { targetEnvironmentId: match.environmentId, hopOverride: match.hopPath };
  }
  const partialLabels = discovered.peers.filter((peer) => peer.label.toLowerCase().includes(lower));
  if (exactLabels.length === 0 && partialLabels.length === 1) {
    const match = partialLabels[0]!;
    return { targetEnvironmentId: match.environmentId, hopOverride: match.hopPath };
  }
  const known = discovered.peers
    .slice(0, 12)
    .map((peer) => `${peer.label} (${peer.environmentId})`)
    .join(", ");
  return yield* new RemoteSurfaceNotFoundError({
    target: trimmed,
    reason:
      exactLabels.length > 1
        ? `Multiple linked machines match "${trimmed}". Pass an exact environmentId: ${known}.`
        : `No linked machine matches "${trimmed}". Known full-access machines: ${known || "none"}.`,
  });
});

const resolveOpenSessionId = Effect.fn("SurfaceHandlers.resolveOpenSessionId")(function* (
  surfaces: SurfaceService.SurfaceService["Service"],
  threadId: ThreadId,
  sessionId: RemoteSurfaceSessionId | undefined,
): Effect.fn.Return<RemoteSurfaceSessionId, RemoteSurfaceNotFoundError> {
  if (sessionId) return sessionId;
  const state = yield* surfaces.state;
  const threadSessions = state.sessions.filter(
    (s) => s.status !== "ended" && s.threadId === threadId,
  );
  const latest = threadSessions.at(-1) ?? state.sessions.filter((s) => s.status !== "ended").at(-1);
  if (!latest) {
    return yield* new RemoteSurfaceNotFoundError({
      target: "session",
      reason: "No remote app or screen surface is open in this thread. Call remote_app_open first.",
    });
  }
  return latest.sessionId;
});

function parseToolAction(
  input: RemoteSurfaceToolActInput,
): Effect.Effect<RemoteSurfaceAction, OrchestratorMcpFailure> {
  switch (input.action) {
    case "press":
    case "focus": {
      const elementId = input.elementId?.trim();
      if (!elementId) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: `Action "${input.action}" requires elementId (e.g. "@e3" from remote_app_inspect).`,
          }),
        );
      }
      return Effect.succeed({ kind: input.action, elementId });
    }
    case "click": {
      if (
        typeof input.u !== "number" ||
        typeof input.v !== "number" ||
        input.u < 0 ||
        input.u > 1 ||
        input.v < 0 ||
        input.v > 1
      ) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: 'Action "click" requires normalized coordinates u and v between 0 and 1.',
          }),
        );
      }
      return Effect.succeed({
        kind: "click",
        u: input.u,
        v: input.v,
        ...(input.button ? { button: input.button } : {}),
        ...(input.clickCount !== undefined
          ? { clickCount: Math.max(1, Math.min(3, input.clickCount)) }
          : {}),
      });
    }
    case "scroll": {
      if (
        typeof input.u !== "number" ||
        typeof input.v !== "number" ||
        input.u < 0 ||
        input.u > 1 ||
        input.v < 0 ||
        input.v > 1
      ) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: 'Action "scroll" requires normalized coordinates u and v between 0 and 1.',
          }),
        );
      }
      return Effect.succeed({
        kind: "scroll",
        u: input.u,
        v: input.v,
        deltaX: Math.max(-2400, Math.min(2400, input.deltaX ?? 0)),
        deltaY: Math.max(-2400, Math.min(2400, input.deltaY ?? 0)),
      });
    }
    case "type": {
      if (!input.text || input.text.length === 0) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: 'Action "type" requires a non-empty text string.',
          }),
        );
      }
      return Effect.succeed({ kind: "type", text: input.text });
    }
    case "key": {
      const key = input.key?.trim();
      if (!key) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: 'Action "key" requires a key name (e.g. "Enter", "Escape", "c").',
          }),
        );
      }
      return Effect.succeed({
        kind: "key",
        key,
        ...(input.modifiers ? { modifiers: input.modifiers } : {}),
      });
    }
  }
}

const handlers = {
  remote_app_list: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const threadScope = yield* McpInvocationContext.requireThreadScope(scope, "remote_app_list");
      const surfaces = yield* SurfaceService.SurfaceService;
      const targetMachine = yield* resolveTargetMachine(surfaces, input.environmentId);
      const filter = input.filter ?? "running";
      const catalog = yield* surfaces.catalog(
        {
          ...(targetMachine.targetEnvironmentId
            ? { targetEnvironmentId: targetMachine.targetEnvironmentId }
            : {}),
          ...(input.query ? { query: input.query } : {}),
          includeInstalled: filter === "all",
          includeIcons: false,
        },
        targetMachine.hopOverride,
      );
      const state = yield* surfaces.state;
      const openSessions = state.sessions
        .filter((s) => s.status !== "ended" && s.threadId === threadScope.thread.threadId)
        .map((s) => ({
          sessionId: s.sessionId,
          title: s.title,
          targetEnvironmentId: s.targetEnvironmentId,
          status: s.status,
        }));
      return {
        environmentId: catalog.environmentId,
        label: catalog.label,
        hostPlatform: catalog.hostPlatform,
        permissions: catalog.permissions,
        apps:
          filter === "displays"
            ? []
            : catalog.apps.map((app) => ({
                appId: app.appId,
                name: app.name,
                running: app.running,
                windowCount: app.windowCount,
              })),
        displays: catalog.displays,
        openSessions,
      };
    }),
  ),
  remote_app_open: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const threadScope = yield* McpInvocationContext.requireThreadScope(scope, "remote_app_open");
      const surfaces = yield* SurfaceService.SurfaceService;
      const targetMachine = yield* resolveTargetMachine(surfaces, input.environmentId);

      let target: RemoteSurfaceTarget;
      if (input.windowId?.trim()) {
        target = { kind: "window", windowId: input.windowId.trim() };
      } else if (input.displayId?.trim()) {
        target = { kind: "display", displayId: input.displayId.trim() };
      } else if (input.app?.trim()) {
        const wanted = input.app.trim();
        const lower = wanted.toLowerCase();
        const catalog = yield* surfaces.catalog(
          {
            ...(targetMachine.targetEnvironmentId
              ? { targetEnvironmentId: targetMachine.targetEnvironmentId }
              : {}),
            query: wanted,
            includeInstalled: true,
            includeIcons: false,
          },
          targetMachine.hopOverride,
        );
        const exact =
          catalog.apps.find((a) => a.appId.toLowerCase() === lower) ??
          catalog.apps.find((a) => a.name.toLowerCase() === lower) ??
          catalog.apps[0];
        target = exact
          ? { kind: "app", appId: exact.appId, appName: exact.name }
          : { kind: "app", appId: wanted, appName: wanted };
      } else {
        target = { kind: "display", displayId: "main", name: "Main Display" };
      }

      const session = yield* surfaces.open(
        {
          ...(targetMachine.targetEnvironmentId
            ? { targetEnvironmentId: targetMachine.targetEnvironmentId }
            : {}),
          target,
          threadId: threadScope.thread.threadId,
          launchIfNeeded: input.launchIfNeeded ?? true,
          ...(input.presentation ? { presentation: input.presentation } : {}),
        },
        targetMachine.hopOverride,
      );

      const note =
        session.status === "needs_permission"
          ? `Opened ${session.title} on ${session.targetEnvironmentLabel}, waiting for Screen Recording permission on that Mac.`
          : session.viewOnly
            ? `Streaming ${session.title} from ${session.targetEnvironmentLabel} in view-only mode (grant Accessibility on that Mac to enable remote input).`
            : `Streaming ${session.title} from ${session.targetEnvironmentLabel} directly in the user's workspace.`;

      return {
        sessionId: session.sessionId,
        targetEnvironmentId: session.targetEnvironmentId,
        targetEnvironmentLabel: session.targetEnvironmentLabel,
        title: session.title,
        status: session.status,
        viewOnly: session.viewOnly,
        windows: session.windows.map((w) => ({
          windowId: w.windowId,
          title: w.title,
          role: w.role,
        })),
        note,
      };
    }),
  ),
  remote_app_inspect: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const threadScope = yield* McpInvocationContext.requireThreadScope(
        scope,
        "remote_app_inspect",
      );
      const surfaces = yield* SurfaceService.SurfaceService;
      const sessionId = yield* resolveOpenSessionId(
        surfaces,
        threadScope.thread.threadId,
        input.sessionId,
      );
      const snapshot = yield* surfaces.snapshot(
        {
          sessionId,
          includeImage: true,
          includeAccessibility: input.includeAccessibility ?? true,
        },
        { forAgent: true },
      );
      if (!snapshot.image) {
        return yield* new RemoteSurfaceUnavailableError({
          reason: `Could not capture a screenshot of "${snapshot.session.title}". Ensure Screen Recording permission is granted on ${snapshot.session.targetEnvironmentLabel}.`,
        });
      }
      return {
        sessionId: snapshot.session.sessionId,
        title: snapshot.session.title,
        targetEnvironmentId: snapshot.session.targetEnvironmentId,
        targetEnvironmentLabel: snapshot.session.targetEnvironmentLabel,
        screenshot: snapshot.image,
        ...(snapshot.accessibility ? { accessibility: snapshot.accessibility } : {}),
      };
    }),
  ),
  remote_app_act: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const threadScope = yield* McpInvocationContext.requireThreadScope(scope, "remote_app_act");
      const surfaces = yield* SurfaceService.SurfaceService;
      const sessionId = yield* resolveOpenSessionId(
        surfaces,
        threadScope.thread.threadId,
        input.sessionId,
      );
      const action = yield* parseToolAction(input);
      return yield* surfaces.act(
        {
          sessionId,
          action,
        },
        { agentThreadId: threadScope.thread.threadId },
      );
    }),
  ),
  remote_app_close: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const threadScope = yield* McpInvocationContext.requireThreadScope(scope, "remote_app_close");
      const surfaces = yield* SurfaceService.SurfaceService;
      yield* surfaces.close(
        input.sessionId
          ? { sessionId: input.sessionId }
          : { threadId: threadScope.thread.threadId },
      );
      return {};
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof SurfaceToolkit.tools>;

const { remote_app_inspect, ...standardHandlers } = handlers;

export const layerStandard = McpToolAccess.toLayer(SurfaceStandardToolkit, standardHandlers);

export const layerInspect = McpToolAccess.toLayer(SurfaceInspectToolkit, {
  remote_app_inspect,
});
