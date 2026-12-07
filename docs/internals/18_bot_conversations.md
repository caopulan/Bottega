# Bot conversations

This is the interaction and state contract for OpenClaw direct conversations and collaboration rooms across web, desktop, and mobile.

## Conversation ownership

- Bots owns independent conversations explicitly created from Bots. Selecting a Bot opens its main conversation; expanding it does not enumerate project or room-owned native sessions.
- A conversation started from a project thread belongs to that project and is not duplicated under Bots.
- One mentioned OpenClaw Bot creates or resumes a project-linked direct session. It uses the existing OpenClaw project-assignment record and its own native session, never the Bot's global main session.
- Multiple mentioned Bots create or resume the collaboration room attached to the source thread. The room is a subsession of that thread.
- A project room without a source thread appears at project level. A standalone room appears under Bots.
- A room's per-member native `t3:group:*` session is an implementation detail reachable from member details, not another sidebar conversation.

## Starting a conversation

The ordinary coding composer treats completed OpenClaw mention chips as routing targets.

- No OpenClaw target: submit to the coding Agent normally.
- One target: create or resume its linked direct session and send the message there.
- Multiple targets: add the targets to the source thread's collaboration room and send the first room message with exactly those members mentioned.
- A message containing OpenClaw routing targets is never written to or submitted to the coding Agent. A persisted chip is resolved against its original environment and Gateway identity; an unresolved chip blocks sending instead of falling back to coding.
- Creation, linking, and first delivery are a server operation with an idempotency key. The service serializes direct conversation creation by source thread and Bot. The unchanged draft retains its admission id on retry; failure leaves the draft intact.
- The new conversation opens after admission. Existing equivalent linked conversations are reused where the owning records permit it.

The top-right room action only creates or opens the room and selects members. It never sends a message or starts a Bot turn. A later message starts work only for its explicit mentions.

## Mention-only rooms

Every room member shares one durable message timeline. User messages, Bot replies, system notices, and Worker results are visible to every member.

- Only explicit, uniquely resolved mentions create deliveries.
- No-mention messages never wake a Bot, including in a one-member room.
- Worker completion publishes a result but does not wake followers.
- `follow` and `silent` are not wake modes in new rooms. Existing rows behave as mention-only; paused and removed members cannot be woken.
- `@all` mentions every current, non-paused member. Ambiguous display-name text is not executable; structured composer chips and unique agent handles carry identity.
- A Bot reply may mention other members or `@all`. Its resolved mentions create deliveries in the same way as a user's mentions.
- A member cannot wake itself. One member receives at most one delivery per message. The room bounds automatic Bot replies after an explicitly addressed user message; system notices and Worker results cannot reset that budget.
- An unmentioned Bot does no model work. When later mentioned, its prompt is built from the shared room history, including user and Bot messages it did not previously process.

The OpenClaw channel supplies per-agent group dispatch. T3's collaboration service owns the shared timeline, mention resolution, delivery idempotency, and loop protection.

## Sidebar and status

Direct project sessions use project conversation rows. A thread-linked room occupies the subsession position and defaults to expanded; a user's manual collapse is retained for the current sidebar session.

When collapsed, the parent row shows a stack of room-member Bot avatars. The stack opens the room. When expanded, the room row shows its title, member count, and state.

Running is an aggregate over real work, not over the currently selected or paginated conversation:

```text
room.running = any member has an admitted or active room delivery
bot.running = any direct session or joined room is running
parent.running = its own active run OR any linked room/subsession is running
```

One source finishing must not clear another source. Running is shown while any source is active; needs-input, failure, and unread remain separate attention signals. Connection availability is not a running state.

Routine OpenClaw status belongs on sidebar rows, the room header, and member avatars. The coding composer does not carry OpenClaw room cards or recipient banners. Its existing native T3 Bot work links retain their own behavior. Project session rows combine persisted ownership with the Gateway activity projection; an offline Gateway does not erase project ownership.

## Composer and timeline

- Typing `@` in a room opens a caret-anchored member completion list with `@all` first.
- Selecting a member inserts an atomic inline chip carrying stable member identity. Backspace removes the chip as one unit.
- Bot avatar context menus provide Mention; mobile uses long press.
- Plain or ambiguous `@name` text does not wake anyone.
- Direct conversations and rooms share the same header geometry, content width, composer surface, user bubbles, assistant frames, Markdown rendering, system notices, timestamps, scrolling, and pagination behavior.
- Room messages do not repeat an OpenClaw badge or a separate mentions badge row. Worker results retain their distinct read-only presentation.

## Verification

The verification boundaries are routing, delivery admission, and model completion. Behavior tests exercise structured targets, coding submission exclusion, mention-only recipients, queued work, handoff limits, retry deduplication, and independent activity sources finishing in different orders. A disposable Gateway verifies the native project session is created, reused, and includes the source context.

Browser and native-client checks exercise mention completion, atomic chips, the default-expanded room, reversible disclosure, and project/Bots ownership. A successful model-to-model handoff additionally requires configured model authentication and a channel-supported runtime. No sidebar list needs full chat histories to compute status.
