import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE collaboration_rooms (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    project_id TEXT,
    worker_thread_id TEXT UNIQUE,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`;
  yield* sql`CREATE TABLE collaboration_members (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES collaboration_rooms(id) ON DELETE CASCADE,
    environment_id TEXT NOT NULL,
    binding_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('mention', 'follow', 'silent', 'paused')),
    session_key TEXT,
    session_id TEXT,
    state TEXT NOT NULL DEFAULT 'ready',
    removed_at INTEGER,
    UNIQUE (room_id, environment_id, binding_id, agent_id)
  )`;
  yield* sql`CREATE INDEX collaboration_members_room ON collaboration_members(room_id, removed_at)`;
  yield* sql`CREATE TABLE collaboration_messages (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    room_id TEXT NOT NULL REFERENCES collaboration_rooms(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    author_json TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('chat', 'worker-result', 'notice')),
    text TEXT NOT NULL,
    mentions_json TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX collaboration_messages_room ON collaboration_messages(room_id, ordinal DESC)`;
  yield* sql`CREATE TABLE collaboration_proposals (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES collaboration_rooms(id) ON DELETE CASCADE,
    worker_thread_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    member_name TEXT NOT NULL,
    instruction TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'rejected', 'failed', 'cancelled')),
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    request_id TEXT,
    run_id TEXT,
    detail TEXT
  )`;
  yield* sql`CREATE INDEX collaboration_proposals_room ON collaboration_proposals(room_id, created_at)`;
  yield* sql`CREATE TABLE collaboration_requests (
    request_id TEXT PRIMARY KEY,
    signature TEXT NOT NULL,
    room_id TEXT NOT NULL REFERENCES collaboration_rooms(id) ON DELETE CASCADE
  )`;
  yield* sql`CREATE TABLE collaboration_deliveries (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES collaboration_messages(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES collaboration_members(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK (state IN ('pending', 'sending', 'done', 'failed', 'cancelled')),
    created_at INTEGER NOT NULL,
    input_json TEXT,
    UNIQUE (message_id, member_id)
  )`;
  yield* sql`CREATE INDEX collaboration_deliveries_state ON collaboration_deliveries(state, created_at)`;
});
