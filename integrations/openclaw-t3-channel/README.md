# T3 Collaboration Channel

This plugin provides native OpenClaw group sessions for T3's discussion chats. T3 owns the visible rooms and membership. OpenClaw owns each participant's conversation. Installing the plugin does not create new Agents or copy existing workspaces.

The adapter is pinned to OpenClaw 2026.12.2, the first supported host version. It refuses the discussion operation on any other version until that version is verified. The Agent's effective model runtime must be explicitly selected as the built-in OpenClaw runtime or the supported Codex runtime. External ACP/CLI bindings, independent goals, busy sessions, and unchecked model fallbacks are rejected. This adapter supplies an exact empty per-turn tool surface and deny-all group policy. It does not register a Worker execution, general session-send, or approval tool.

## Install on a Gateway

Review this local directory, then install it on the chosen OpenClaw Gateway host. This is a local package, not a published registry package. Use the host's normal local-plugin confirmation flow:

```sh
openclaw plugins install --link /absolute/path/to/integrations/openclaw-t3-channel
openclaw config set channels.t3.enabled true
openclaw config validate
```

Restart that Gateway only when it is safe to interrupt it. If OpenClaw requires explicit confirmation for installing a local package, review the source and complete its normal confirmation. No new per-room OAuth token or separate Bot identity is needed. T3 uses its existing authenticated Gateway connection. Check the Agent's Models settings for a supported explicit runtime if T3 reports that a discussion is unavailable.

In T3, open Bots and create a Bot chat, use a project's **+ → New bot session**, or invite Bots from an existing Worker. The Chat uses a stable room ID independent of the number of members. In a Worker-linked chat, automatic result notifications can produce discussion and a proposed instruction. T3 validates that proposal and dispatches it to the Worker automatically, without a separate human confirmation. Normal Worker controls and permission mode still apply. Removing or pausing a member stops its future collaboration deliveries.

For another environment, link it in T3 and authorize its Gateway separately. The receiving environment must also have this channel plugin and the matching T3 implementation. The peer transport is scoped to roster reads and tool-disabled discussion; it cannot approve or start Worker turns.

The plugin retains read-only discussion delivery receipts in the selected Gateway state directory. An interrupted delivery whose outcome cannot be recovered is reported rather than silently repeated. The existing Main Session and other Agents' tool policy are not changed.

Active discussion replies can be read incrementally by T3 through the exact delivery progress method. The original write still returns one terminal receipt; partial replies never wake another participant. No tool policy is changed.
