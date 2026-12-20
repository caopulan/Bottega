# Bot conversations

This is the interaction and state contract for OpenClaw direct conversations and collaboration rooms across web, desktop, and mobile.

## Conversation ownership

- Bots owns independent conversations explicitly created from Bots. Selecting a Bot opens its main conversation; expanding it does not enumerate project or room-owned native sessions.
- A conversation started from a project thread belongs to that project and is not duplicated under Bots.
- Mentioning one or more OpenClaw Bots in a project thread creates or resumes the collaboration room attached to the source thread. The room is a subsession of that thread and can be promoted (`promote`) to a top-level project room, preserving its history while detaching it from the source thread.
- A project room without a source thread (created directly or promoted from a thread) appears at project level. A standalone room appears under Bots.
- A room's per-member native `t3:group:*` session is an implementation detail reachable from member details, not another sidebar conversation.

Databases upgraded from the native Bot runtime can still contain its internal threads and schedules. Keep those threads out of ordinary discovery and leave schedules with a stored Bot destination dormant. Treating a missing destination as a new thread would execute an old automation in a different context.

## Starting a conversation

The ordinary coding composer treats completed OpenClaw mention chips as routing targets.

- No OpenClaw target: submit to the coding Agent normally.
- One or more targets: add the targets to the source thread's attached collaboration room, send the message mentioning exactly those members, and open the room panel alongside the thread.
- A message containing OpenClaw routing targets is never written to or submitted to the coding Agent. A persisted chip is resolved against its original environment and Gateway identity; an unresolved chip blocks sending instead of falling back to coding.
- Creation, linking, and first delivery are a server operation with an idempotency key. The unchanged draft retains its admission id on retry; failure leaves the draft intact.
- The attached room opens after admission. Existing active attached rooms for that thread are reused; promoting a room detaches it so a subsequent mention starts a fresh attached room without colliding with the promoted one.

The top-right room action only creates or opens the room and selects members. It never sends a message or starts a Bot turn. A later message starts work only for its explicit mentions (or room reply settings).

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

Local Bot room deliveries inherit each Agent's configured tool permissions without extra restrictions, matching an ordinary Bot session in a group chat. Remote peer deliveries over linked environments continue to use the tool-disabled peer discussion operation. A delivery's policy is persisted with its prompt before submission so retries retain the original authority.

Bot rooms and Bottega-managed OpenClaw conversations automatically generate concise titles via Bottega's `TextGeneration` service after the first message (unless manually named) and support manual rename and title regeneration, stored in T3's SQLite database.

## Sidebar and status

Direct project sessions and independent project rooms share the normal session row, ordering, and settled shelf. Their owning environment persists settlement without archiving the OpenClaw session or collaboration room. A new user message reopens the conversation. A thread-linked room occupies the subsession position and defaults to expanded; a user's manual collapse is retained for the current sidebar session.

When collapsed, the parent row shows a stack of room-member Bot avatars. The stack opens the room. When expanded, the room row shows its title, member count, and state.

Running is an aggregate over real work, not over the currently selected or paginated conversation:

```text
room.running = any member has an admitted or active room delivery
bot.running = any direct session or joined room is running
parent.running = its own active run OR any linked room/subsession is running
```

One source finishing must not clear another source. Running is shown while any source is active; needs-input, failure, and unread remain separate attention signals. Connection availability is not a running state.

Routine OpenClaw status belongs on sidebar rows, the room header, and member avatars. The coding composer does not carry OpenClaw room cards or recipient banners. Project session rows combine persisted ownership with the Gateway activity projection; an offline Gateway does not erase project ownership.

## Composer and timeline

- Typing `@` in a room opens a caret-anchored member completion list with `@all` first.
- Selecting a member inserts an atomic inline chip carrying stable member identity. Backspace removes the chip as one unit.
- Bot avatar context menus provide Mention; mobile uses long press.
- Plain or ambiguous `@name` text does not wake anyone.
- Direct conversations and rooms project their own authoritative histories into the same timeline renderer on each platform. The renderer determines the visual role of a row from its author, content, origin, and presentation; it does not branch on whether the destination is a direct chat or a room.

### Information families

The timeline follows the conventions of an IM conversation with the additional distinctions required for an agent that executes work. Slack and Feishu both distinguish the sender, message subtype and structured content independently; Discord uses references for attribution, and Teams supports actionable cards. See [Slack message events](https://docs.slack.dev/reference/events/message/), [Feishu message management](https://open.feishu.cn/document/server-docs/im-v1/message/intro), [Discord message references](https://docs.discord.com/developers/resources/message), and [Teams cards](https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/what-are-cards).

| Family       | Information                                                                                                                                                                      | Presentation                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Conversation | Human messages, Bot replies, visible native channel messages                                                                                                                     | User bubble or Bot reply, shared Markdown and content parts, author, timestamp, copy, participant mention action                  |
| Source event | Webhook inputs, Bottega MCP posts and assignments, native inter-session and subagent deliveries, scheduled or heartbeat inputs, Goal and execution continuations, Worker results | One compact event card with source, summary, time, disclosure, full body and source-session link when it has a verified T3 source |
| Run activity | Reasoning, commentary, progress, tool calls and results, including an MCP tool called by a Bot                                                                                   | Compact expandable work log; adjacent work from the same run is grouped and respects tool-call visibility                         |
| Attention    | Pending questions, approvals and credential requests                                                                                                                             | Action card with the actual request and available responses; requests are not inferred from ordinary text                         |
| System       | Reset, compaction, membership and room notices, stopped or failed deliveries                                                                                                     | Lightweight divider; failure or required attention has a distinct status                                                          |

Attention cards share presentation across a Bot's direct chat and its room turn. Their authority stays with the issuing Gateway. A system-agent approval can name its delegated workspace in place of the invoking chat's session ID. Only the exact delegated identity for that agent and session key can use the caller's active run to establish ownership. Ordinary execution and plugin requests keep their native session checks. A secret-store question goes back to OpenClaw through its question protocol. It must never enter the chat draft, message queue or a coding agent's credential delivery flow.

Files, images, audio, video, code, Markdown and links are message content rather than separate author types. Running, unread and connection health are conversation state, not synthetic chat messages. Zen mode may hide execution traces and intermediate responses, but keeps real inputs, source events, final replies and attention signals.

OpenClaw 2026.12.2 supplies visible user, assistant, tool and system records; content parts, reasoning/commentary, activity, compaction/reset and failure metadata; and input provenance separating external users, inter-session messages and internal system inputs. HTTP webhooks, internal lifecycle hooks and plugin hooks are distinct mechanisms. Only visible transcript records become timeline entries. [OpenClaw hooks](https://docs.openclaw.ai/automation/hooks), [session tools](https://docs.openclaw.ai/session-tool), and [transcript events](https://docs.openclaw.ai/reference/session-management-compaction/schema) describe the corresponding native surfaces.

An inbound MCP message is a source event; an MCP call performed by a Bot is run activity. The T3 host attaches verified project-session origin from assignment receipts or the authenticated Worker posting path. User-directed assignments retain a human bubble and source link. The outbound prompt still includes its source identifiers; the UI removes the technical wrapper only when it matches a persisted assignment for the exact native session. Older assignments without recorded caller provenance are identified as session messages, rather than falsely marked as MCP.

The existing `notify_openclaw` MCP transports T3 session reports through an HTTP Hook. The Gateway-attested Hook and the producer's exact report envelope allow a T3 notification to use the same event card with its declared status, body and source link. Cards for T3 session inputs show the owning project's icon and name and the current session's Agent icon and title, with a source link independent of message disclosure. Clients use keyed shell and thread metadata reads, including for threads omitted from the sidebar; they do not subscribe to the source conversation's history. A legacy link without an environment resolves in the receiving environment or to a unique known thread. Without source metadata the supplied title remains a fallback. The declared status is descriptive and never controls the actual session's activity state. Ordinary Hook payloads and text quoted by users retain their original classification.

When a Hook posts a summary into the main session, the Gateway can omit the original report envelope. Recover a source link only from a unique, matching system-created job for that agent, including the verified report envelope and the same announced reply. A title alone cannot identify a thread. Keep the summary visible without a link when verification fails. This lookup belongs to transcript projection so the sidebar never needs to download job histories.

The Codex runtime can mirror a scheduled input without message provenance. The projection recognizes its initial input only when Gateway session facts identify a system-created cron session, the recorded entry is the initial one, and the prompt's Job ID matches that session's key. A matched external-content boundary identifies the Hook body. The model-facing wrapper is not displayed as a human message; ordinary messages and later human inputs are not reclassified from text alone.

The collaboration timeline contains user messages, Bot replies, explicit Worker posts, Worker results and room notices. The native channel's partial-reply callback publishes an in-flight view of each admitted delivery; linked Worker instructions inside the reply envelope are never shown as partial chat content. The room's optional progress feed sends only live replies, with the same identity as the eventual durable message. Terminal snapshots replace the provisional row, including on failure or cancellation. Older clients and Gateways continue to receive final-only replies. Provisional text never admits a mention or starts work.

Native artifact references and offloaded inbound media remain attached to their original message. Both clients request a fresh download ticket from the owning environment under its existing Gateway and host-file permissions. The host signs the exact Gateway download rather than sending internal paths, credential tokens or file bytes through the room or chat stream. Room attachments are taken from the delivered payload and the exact completed native run; private session history and arbitrary filesystem paths are not shared. External URLs require an explicit open. A member on another linked environment uses that environment's existing client file access when opening its native files. Per-member native group histories are not merged indiscriminately into that timeline: internal discussion prompts and private direct conversations would otherwise appear repeatedly or leak into another conversation. Delivery of an external event to a room must be explicit. The event renderer already defines how to present it once the room transport records it. Tool-disabled room delivery does not fabricate questions, approvals or tools that its runtime does not expose.

## Verification

The verification boundaries are routing, delivery admission, and model completion. Behavior tests exercise structured targets, coding submission exclusion, mention-only recipients, queued work, handoff limits, retry deduplication, and independent activity sources finishing in different orders. A disposable Gateway verifies the native project session is created, reused, and includes the source context.

Browser and native-client checks exercise mention completion, atomic chips, the default-expanded room, reversible disclosure, and project/Bots ownership. A successful model-to-model handoff additionally requires configured model authentication and a channel-supported runtime. No sidebar list needs full chat histories to compute status.
