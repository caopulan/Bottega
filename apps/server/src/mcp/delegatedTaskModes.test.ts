import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { ACP_SESSION_MODE_OPTION_ID } from "@renaissancemind/provider-acp/server/sessionConfig";
import { refuseAgentModePick } from "./delegatedTaskModes.ts";

it.effect("refuses a new native agent mode for a limited caller", () =>
  Effect.gen(function* () {
    const picked = [{ id: ACP_SESSION_MODE_OPTION_ID, value: "restricted" }];
    const failure = yield* refuseAgentModePick({
      callerRuntimeMode: "auto",
      descriptors: [],
      picked,
      held: undefined,
    }).pipe(Effect.flip);
    assert.equal(failure.code, "runtime_mode_escalation_denied");
    yield* refuseAgentModePick({
      callerRuntimeMode: "auto",
      descriptors: [],
      picked,
      held: picked,
    });
  }),
);

it.effect("allows a reasoning option without treating it as a permission mode", () =>
  refuseAgentModePick({
    callerRuntimeMode: "auto",
    descriptors: [
      {
        id: "thought",
        label: "Reasoning",
        type: "select",
        options: [{ id: "high", label: "High" }],
        role: "reasoning",
      },
    ],
    picked: [{ id: "thought", value: "high" }],
    held: undefined,
  }),
);
