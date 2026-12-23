# Bottega Collaboration Channel

This plugin connects Bottega rooms and Worker discussions to OpenClaw. A single assistant opened from a project uses the Gateway directly and needs no channel plugin. Bottega owns the visible rooms and membership. OpenClaw owns each participant's conversation. Installing the plugin does not create new Agents or copy existing workspaces.

The adapter is pinned to OpenClaw 2026.12.2. The Agent tools operation uses a separate direct conversation for each participant in each room, with the Agent's configured runtime, tools, memory and permissions. Its replies are visible to room members. The discussion operation uses group context and disables tools. That operation requires the built-in OpenClaw runtime or the supported Codex runtime, with no external bindings, independent goals, or unverified model fallbacks. Linked environments need full access to use Agent tools.

## Install on a Gateway

Review this local directory, then install it on the chosen OpenClaw Gateway host. This is a local package, not a published registry package. Use the host's normal local-plugin confirmation flow:

```sh
openclaw plugins install --link /absolute/path/to/integrations/openclaw-bottega-channel
openclaw config set channels.t3.enabled true
openclaw config validate
```

Restart that Gateway only when it is safe to interrupt it. If OpenClaw requires explicit confirmation for installing a local package, review the source and complete its normal confirmation. No new per-room OAuth token or separate Bot identity is needed. Bottega uses its existing authenticated Gateway connection. Check the Agent's Models settings for a supported explicit runtime if Bottega reports that a discussion is unavailable.

In Bottega, open Bots and create a Bot chat, select multiple assistants from a project’s **+ → New bot session**, or invite Bots from an existing Worker. The Chat uses a stable room ID independent of the number of members. In a Worker-linked chat, automatic result notifications can produce discussion and a proposed instruction. The room’s **Auto-send to worker** switch controls dispatch. When it is off, a participant reviews the proposal in the discussion before sending it to the Worker. Normal Worker controls and permission mode still apply. Removing or pausing a member stops its future collaboration deliveries.

For another environment, link it in Bottega and authorize its Gateway separately. The receiving environment must also have this channel plugin and the matching Bottega implementation. Only the host that owns the project can supply a local working directory.

The plugin retains delivery receipts in the selected Gateway state directory. An interrupted delivery whose outcome cannot be recovered is reported rather than silently repeated. Update and reload the plugin to use configured Agent tools in existing Bot chats. The native room session key and its history remain unchanged.

Room replies expose progress for their exact delivery. Updated hosts also support validated room uploads and cancellation of an individual delivery. An older peer can still participate with text. The original write still returns one terminal receipt; partial replies never wake another participant.

## Verification

Run the disposable Gateway suite with `BOTTEGA_TEST_KEEP_PROVIDER_ENV=1 BOTTEGA_OPENCLAW_TEST_BINARY="$(command -v openclaw)" vp test run apps/server/src/bots/openclaw/operations.integration.test.ts`. To exercise a real model's tool surface, also set `BOTTEGA_OPENCLAW_TEST_MODEL` and its provider's API key environment variable, and select the test named `uses the configured tools in an existing Bot session`. That test runs three model turns against a random file in the temporary workspace.
