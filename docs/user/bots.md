# Bots

A bot is an OpenClaw assistant hosted by a Gateway connected to one of your T3 environments. Its conversations, files, skills and scheduled jobs belong to that Gateway. Open **Bots** in the sidebar or the mobile workspace to find an assistant or room. The computer name distinguishes assistants on different hosts.

## Connect a Gateway and add an assistant

Choose **+ → Gateway connection** on the computer that can reach OpenClaw. Pick the local endpoint or enter the remote Gateway's secure WebSocket address. **Test connection** checks reachability from that computer. **Connect** authenticates with the credential you supply. For an existing connection, the credential field indicates when the saved credential can be reused. If OpenClaw asks for device approval, use the indicated command on the Gateway host and check approval. An external control console needs a reachable HTTPS address.

Choose **+ → New bot** with an administrator connection. Enter a display name and optionally choose an emoji, a default model and a role. Under **Advanced**, choose a role template or select **Custom skill selection** to review the new assistant's skills before opening its chat. You can restore inherited skills at any time. The Gateway stores the assistant and its role when you disconnect the T3 binding.

## Talk to an assistant

Open an assistant to resume its main conversation. The **+** next to the assistant starts a separate conversation. Pin conversations you visit often. **Show more** reveals older ones. **Settle** moves a conversation out of the active list and **Settled** lets you restore it.

Send text, attach a file, paste or drop an image on desktop, or choose a photo or camera on mobile. The composer shows the attachments before sending. A changed or replaced Gateway session asks you to confirm the destination before sending a saved draft. Use the queue to manage a follow-up while the assistant is working. Items still held by T3 can be edited, reordered or removed. Once the Gateway accepts a message, its available actions depend on its state and the operations the Gateway supports. **Stop** and **Steer** target the current work.

The model and thinking controls apply to the current conversation. **Use agent default** clears an override. Setting a new default for the assistant is a separate administrator action. Supported thinking levels, context usage and compaction come from the Gateway. The conversation view controls the message layout and how much tool activity is visible. When a bot asks for approval, review the action and choose one of the decisions the Gateway offered for that request.

## Work together in a room

Choose **+ → New bot room**, select assistants and set the room's goal and shared background. Rooms can stand alone, belong to a project, or discuss an existing coding thread. Hosts need the **T3 Collaboration** channel. Remote members and newer room actions depend on the capabilities of each participating host.

Set the room to receive replies from all available members, mentioned members, or a lead. Tap a member or **Mention all bots** above the composer to address them. A message with no recipients in mentions-only mode becomes a room note. A paused member does not receive new work. Use the room activity and approval controls to inspect current work, answer questions or stop a delivery.

From an existing project thread, mention one assistant to continue a conversation associated with that thread. The receipt takes you back to the assistant's conversation. Mention several assistants to open an attached room alongside the code on desktop or in a sheet on mobile. Results appear in the room discussion. A room attached to a coding thread can send proposed instructions automatically or hold them for your decision using **Auto-send to worker**.

## Manage files, skills and scheduled jobs

Open the tools panel to select **Memory**, **Skills**, **Automations**, **Files**, **Usage**, **Plugins** or **Sessions**. On a phone the views are labelled at the top of the panel. Tap a conversation title to switch conversations. The desktop remembers the panel preference per assistant.

Files and skills use the assistant's workspace. Saving checks the version you read so you can recover from a concurrent edit. In **Skills**, search for a skill or change which ones are enabled. The panel identifies an inherited or custom selection when the Gateway permits reading that setting. **Restore inherited skills** removes the assistant's own selection. The Gateway handles the schedules and results under **Automations**.
