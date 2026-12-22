import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  NodeId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
  type ConsentRequestStatus,
  type OrchestrationV2ServerCommand,
} from "@renaissancemind/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ConsentRequests from "./ConsentRequests.ts";

const threadId = ThreadId.make("thread-consent-1");
const turnItemId = TurnItemId.make("turn-item:consent-request:1");
const projectId = ProjectId.make("project-consent-1");
const otherProjectId = ProjectId.make("project-consent-2");
const runId = RunId.make("run-consent-1");
const nodeId = NodeId.make("node-consent-1");
const now = DateTime.makeUnsafe("2026-12-20T00:00:00.000Z");

const withService = <A, E>(
  body: (input: {
    readonly service: ConsentRequests.ConsentRequests["Service"];
    readonly dispatched: Array<OrchestrationV2ServerCommand>;
  }) => Effect.Effect<A, E>,
  options: {
    readonly initialStatus?: ConsentRequestStatus;
    readonly runStatus?: "running" | "completed";
    readonly closedFirst?: boolean;
  } = {},
) =>
  Effect.gen(function* () {
    const dispatched: Array<OrchestrationV2ServerCommand> = [];
    let consentStatus: ConsentRequestStatus = options.initialStatus ?? "pending";
    const layer = ConsentRequests.layer.pipe(
      Layer.provide(
        Layer.succeed(ThreadManagementService.ThreadManagementService, {
          getThreadRecords: () =>
            Effect.succeed({
              thread: { id: threadId, projectId },
              runs: [{ id: runId, status: options.runStatus ?? "running" }],
              turnItems: [
                {
                  id: turnItemId,
                  threadId,
                  runId,
                  nodeId,
                  type: "consent_request",
                  label: "Force-push to main",
                  reason: "Update release branch on origin",
                  details: "git push --force origin main",
                  consentStatus,
                  status: consentStatus === "pending" ? "waiting" : "completed",
                  title: "Force-push to main",
                  startedAt: now,
                  completedAt: consentStatus === "pending" ? null : now,
                  updatedAt: now,
                  ordinal: 1,
                  providerThreadId: null,
                  providerTurnId: null,
                  nativeItemRef: null,
                  parentItemId: null,
                },
              ],
            } as never),
          dispatch: (command: OrchestrationV2ServerCommand) =>
            Effect.sync(() => {
              dispatched.push(command);
              if (command.type === "consent_request.record") {
                consentStatus = options.closedFirst ? "cancelled" : command.consentStatus;
              }
              return { sequence: dispatched.length };
            }),
        } as never),
      ),
    );
    const service = yield* ConsentRequests.ConsentRequests.pipe(Effect.provide(layer));
    return yield* body({ service, dispatched });
  });

describe("resolveEffectiveAutoApproveConsent", () => {
  it("defaults to false across global, project, and thread scopes", () => {
    assert.isFalse(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: DEFAULT_SERVER_SETTINGS,
        projectId,
        threadAutoApproveConsent: null,
      }),
    );
  });

  it("honors environment-wide, project-level, and thread-level overrides in precedence order", () => {
    const globalOn = { ...DEFAULT_SERVER_SETTINGS, autoApproveConsent: true };
    const projectOff = {
      ...globalOn,
      projectSettingsOverrides: {
        [projectId]: { autoApproveConsent: false },
      },
    };

    // Environment-wide on applies to projects without overrides.
    assert.isTrue(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: projectOff,
        projectId: otherProjectId,
        threadAutoApproveConsent: null,
      }),
    );
    // Project override false wins over environment-wide true.
    assert.isFalse(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: projectOff,
        projectId,
        threadAutoApproveConsent: null,
      }),
    );
    // Thread override true wins over project override false.
    assert.isTrue(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: projectOff,
        projectId,
        threadAutoApproveConsent: true,
      }),
    );
    // Thread override false wins over environment-wide true.
    assert.isFalse(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: globalOn,
        projectId: otherProjectId,
        threadAutoApproveConsent: false,
      }),
    );
  });

  it("stays independent of defaultRuntimeMode", () => {
    const fullAccessConsentOff = {
      ...DEFAULT_SERVER_SETTINGS,
      defaultRuntimeMode: "full-access" as const,
      autoApproveConsent: false,
    };
    const supervisedConsentOn = {
      ...DEFAULT_SERVER_SETTINGS,
      defaultRuntimeMode: "approval-required" as const,
      autoApproveConsent: true,
    };
    assert.isFalse(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: fullAccessConsentOff,
        projectId,
        threadAutoApproveConsent: null,
      }),
    );
    assert.isTrue(
      ConsentRequests.resolveEffectiveAutoApproveConsent({
        settings: supervisedConsentOn,
        projectId,
        threadAutoApproveConsent: null,
      }),
    );
  });
});

describe("ConsentRequests.answer", () => {
  it.effect("records approved for a single approval", () =>
    withService(({ service, dispatched }) =>
      Effect.gen(function* () {
        yield* service.answer({ threadId, turnItemId, answer: "approve" });
        assert.equal(dispatched.length, 1);
        const record = dispatched[0];
        assert.equal(record?.type, "consent_request.record");
        if (record?.type === "consent_request.record") {
          assert.equal(record.consentStatus, "approved");
        }
      }),
    ),
  );

  it.effect("enables thread autoApproveConsent and records approved for approve_thread", () =>
    withService(({ service, dispatched }) =>
      Effect.gen(function* () {
        yield* service.answer({ threadId, turnItemId, answer: "approve_thread" });
        assert.equal(dispatched.length, 2);
        assert.equal(dispatched[0]?.type, "thread.metadata.update");
        if (dispatched[0]?.type === "thread.metadata.update") {
          assert.equal(dispatched[0].autoApproveConsent, true);
        }
        assert.equal(dispatched[1]?.type, "consent_request.record");
        if (dispatched[1]?.type === "consent_request.record") {
          assert.equal(dispatched[1].consentStatus, "approved");
        }
      }),
    ),
  );

  it.effect("records declined with optional note", () =>
    withService(({ service, dispatched }) =>
      Effect.gen(function* () {
        yield* service.answer({
          threadId,
          turnItemId,
          answer: "decline",
          note: "Use a feature branch instead.",
        });
        assert.equal(dispatched.length, 1);
        const record = dispatched[0];
        assert.equal(record?.type, "consent_request.record");
        if (record?.type === "consent_request.record") {
          assert.equal(record.consentStatus, "declined");
          assert.equal(record.note, "Use a feature branch instead.");
        }
      }),
    ),
  );

  it.effect("rejects answering an already-answered card", () =>
    withService(
      ({ service }) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            service.answer({ threadId, turnItemId, answer: "approve" }),
          );
          assert.isTrue(Exit.isFailure(exit));
        }),
      { initialStatus: "approved" },
    ),
  );

  it.effect("rejects answering after the owning run stopped", () =>
    withService(
      ({ service }) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            service.answer({ threadId, turnItemId, answer: "approve" }),
          );
          assert.isTrue(Exit.isFailure(exit));
        }),
      { runStatus: "completed" },
    ),
  );
});
