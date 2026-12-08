import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@renaissancemind/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import { runMigrations } from "../../persistence/Migrations.ts";
import { makeConversationSidebar } from "./conversationSidebar.ts";
import { makeProjectSessionSidebar } from "./projectSessionSidebar.ts";

describe("OpenClaw session sidebars", () => {
  it.effect(
    "keeps independent pin and visibility choices for each bound agent, including an empty main chat",
    () =>
      Effect.gen(function* () {
        yield* runMigrations();
        const ref = {
          kind: "organize" as const,
          bindingId: "gateway",
          agentId: "main",
          sessionKey: "global",
        };
        const sidebar = yield* makeConversationSidebar;
        assert.deepStrictEqual(yield* sidebar.list(ref), []);
        yield* sidebar.organize({ ...ref, action: "settle" });
        assert.deepStrictEqual(yield* sidebar.list(ref), [
          { key: "global", pinned: null, settled: true },
        ]);
        yield* sidebar.organize({ ...ref, action: "unpin" });
        yield* sidebar.organize({ ...ref, action: "unsettle" });
        yield* sidebar.organize({ ...ref, action: "unsettle" });
        const restored = yield* makeConversationSidebar;
        assert.deepStrictEqual(yield* restored.list(ref), [
          { key: "global", pinned: false, settled: false },
        ]);
        yield* restored.organize({ ...ref, action: "pin" });
        yield* restored.organize({ ...ref, action: "settle" });
        assert.deepStrictEqual(yield* sidebar.list(ref), [
          { key: "global", pinned: true, settled: true },
        ]);
        assert.deepStrictEqual(yield* sidebar.list({ ...ref, agentId: "other" }), []);
        assert.deepStrictEqual(yield* sidebar.list({ ...ref, bindingId: "other" }), []);
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
  it.effect("settles existing sessions, restores them and only reopens for new sends", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 147 });
      yield* sql`INSERT INTO openclaw_project_assignments(id,binding_id,agent_id,session_key,source_thread_id,project_id,request_id,instruction,message,phase,created_at)
        VALUES ('assignment','gateway','main','agent:main:t3-project-existing','thread','project','first','Review','Review','done',10)`;
      yield* runMigrations();
      const sidebar = yield* makeProjectSessionSidebar;
      const ref = {
        bindingId: "gateway",
        agentId: "main",
        sessionKey: "agent:main:t3-project-existing",
      };
      const state = sql<{
        settled_at: number | null;
        unsettled_at: number | null;
        latest_user_message_at: number | null;
      }>`SELECT settled_at, unsettled_at, latest_user_message_at FROM openclaw_project_session_sidebar`;
      yield* sidebar.recordSend(ref, "send-one", 20);
      yield* TestClock.setTime(30);
      yield* sidebar.setSettled({ ...ref, settled: true });
      yield* TestClock.setTime(40);
      yield* sidebar.setSettled({ ...ref, settled: true });
      yield* sidebar.recordSend(ref, "send-one", 50);
      assert.deepStrictEqual(yield* state, [
        { settled_at: 30, unsettled_at: null, latest_user_message_at: 20 },
      ]);

      yield* sidebar.setSettled({ ...ref, settled: false });
      yield* TestClock.setTime(50);
      yield* sidebar.setSettled({ ...ref, settled: false });
      assert.deepStrictEqual(yield* state, [
        { settled_at: null, unsettled_at: 40, latest_user_message_at: 20 },
      ]);

      yield* sidebar.setSettled({ ...ref, settled: true });
      yield* sidebar.recordSend(ref, "send-two", 51);
      assert.deepStrictEqual(yield* state, [
        { settled_at: null, unsettled_at: null, latest_user_message_at: 51 },
      ]);
      assert.strictEqual((yield* sql`SELECT * FROM openclaw_project_assignments`).length, 1);
      const failure = yield* Effect.flip(
        sidebar.setSettled({ ...ref, agentId: "other", settled: true }),
      );
      assert.propertyVal(failure, "reason", "missing");
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
});
