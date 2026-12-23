# Bots

A bot is an OpenClaw assistant hosted by a Gateway connected to one of your T3 environments. Its conversations, files, skills and scheduled jobs belong to that Gateway. Open **Bots** in the sidebar or the mobile workspace to find an assistant or room. The computer name distinguishes assistants on different hosts.

## Connect a Gateway and add an assistant

Choose **+ → Gateway connection** on the computer that can reach OpenClaw. Pick the local endpoint or enter the remote Gateway's secure WebSocket address. **Test connection** checks reachability from that computer. **Connect** authenticates with the credential you supply. For an existing connection, the credential field indicates when the saved credential can be reused. If OpenClaw asks for device approval, use the indicated command on the Gateway host and check approval. An external control console needs a reachable HTTPS address.

Choose **+ → New bot** with an administrator connection. Enter a display name and optionally choose an emoji, a default model and a role. Under **Advanced**, choose a role template or select **Custom skill selection** to review the new assistant's skills before opening its chat. You can restore inherited skills at any time. The Gateway stores the assistant and its role when you disconnect the T3 binding.

## Talk to an assistant

Open an assistant to resume its main conversation. The **+** next to the assistant starts a separate conversation. Pin conversations you visit often. **Show more** reveals older ones. **Settle** moves a conversation out of the active list and **Settled** lets you restore it.

Send text, attach a file, paste or drop an image on desktop, or choose a photo or camera on mobile. A changed or replaced Gateway session asks you to confirm the destination before sending a saved draft.

While the assistant is working, the composer uses your preference to queue a follow-up or steer the current turn when supported. **Stop** interrupts that turn and pauses messages still waiting in Bottega. Send a new message or choose **Resume thread** to continue the queue. You can edit, reorder or remove messages while Bottega holds them.

The model and thinking controls apply to the current conversation. **Use agent default** clears an override. Setting a new default for the assistant is a separate administrator action. Supported thinking levels, context usage and compaction come from the Gateway. The conversation view controls how much tool activity is visible. When a bot asks for approval, review the action and choose one of the decisions the Gateway offered for that request.

## Start a bot in a project

Choose **+ → New bot session** beside the project. Select one assistant and choose **Start bot session** to open a separate conversation with that assistant. The conversation stays under the project. **Memory** and **Skills** use the assistant’s own workspace. When the Gateway can open the project folder, **Files** and commands use the project directory.

If the project lives on another computer, the assistant receives the project name, host and path as context. Access to that computer still depends on its connection and permissions. Selecting several assistants opens a room instead.

## Work together in a room

From **Bots**, choose **+ → New bot room** and select the participants. You can add a goal and shared background in **Room settings**. Rooms can stand alone, belong to a project, or discuss an existing coding thread. Hosts need the **Bottega Collaboration** channel. Remote members and newer room actions depend on the capabilities of each participating host.

Open **Room settings** in the header to manage members and choose who replies. Tap a bot’s status above the composer to mention that bot. A message with no recipients in mentions-only mode becomes a room note. A paused member does not receive new work. Use the room activity and approval controls to inspect current work, answer questions or stop a delivery.

From an existing project thread, mention one or more assistants to open the thread's attached bot room alongside the code on desktop or in a sheet on mobile. The room appears as a subsession under that thread in the sidebar and can be moved to the top level of the project at any time. Bot conversations and rooms automatically generate titles from their messages and support renaming or regenerating titles from the sidebar or header menu.

## Manage files, skills and scheduled jobs

Open the tools panel to select **Memory**, **Skills**, **Automations**, **Files**, **Usage**, **Plugins** or **Sessions**. On a phone the views are labelled at the top of the panel. Tap a conversation title to switch conversations. The desktop remembers the panel preference per assistant.

Outside a project, files default to the assistant's workspace. Saving checks the version you read so you can recover from a concurrent edit. In **Skills**, search for a skill or change which ones are enabled. The panel identifies an inherited or custom selection when the Gateway permits reading that setting. **Restore inherited skills** removes the assistant's own selection. The Gateway handles the schedules and results under **Automations**.
