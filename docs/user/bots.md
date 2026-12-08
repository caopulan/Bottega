# Bots

A bot keeps a set of instructions and project notes on one T3 Code environment. Each assignment gets a work item that you can follow through execution, questions and delivery. The server can keep working after you close the app.

## Create a bot and give it work

Choose **New bot** from the sidebar or the Bots directory. On mobile, open **Bots** in the workspace tabs. Enter a name and describe what the bot does, or choose **Template** to start with a built-in role. Select the computer that will run the bot. Under **Projects**, search by name or folder and select the projects it can use.

The bot inherits each project's model until you pick one under **Agent**. This opens the chat model picker, where you can also set the bot's permissions. You can change its projects, agent, picture and required skills in **Bot settings**.

Select a bot's name to open its persistent chat. Opening the workspace and browsing its panels do not start a model run; send a message to start the conversation. Open **Work items** to choose a project and assign a task. Choose **New worktree** for changes that need a separate checkout. In a project conversation, type `@` and choose **Mention bot** to refer to it or **Assign to bot** to review the message and attachments before submitting work. The source conversation links to the work item and its result. Bots can explicitly hand work to another bot bound to the same project; the source and target work remain linked.

The workspace's panels contain work items, memory, files, connectors, automations, and settings. The sidebar shows up to five pinned or recently used bots. **View all bots** opens the searchable directory. A project's sidebar menu can show its bot threads, and you can pin one you visit often.

## Import a Grok Bot

Open **Bots → Import from Grok Bot**. Copy the export request into the Grok Bot you want to move. Choose its JSON file or paste its reply, check the name and topic count, then select **Import bot**. That environment stores the bot's identity, responsibilities, owner preferences, shared memory and topic notes. The bot uses the environment's default provider. You can bind projects and connectors in its settings.

Importing the same export again opens the bot you already imported and keeps your edits. A different export creates a separate bot. The export request asks for the bot's own notes and configuration. Grok chat transcripts, login sessions and active automations stay with their source.

## Switch bot chats

Expand a bot in the left sidebar to see its Home chat, other chats and project work sessions. **New bot chat** starts a separate conversation with the same bot and shared memory. Select a session to continue it in the center. The right panel opens the bot's work items, memory, files, automations, connectors and settings. On a narrow screen, **Bot details** switches from chat to the panel.

## Work with OpenClaw

In **Bots**, select the computer that can reach your OpenClaw Gateway and choose **Connect OpenClaw**. Enter its WebSocket address and the Gateway or setup credential. A Gateway running on that computer usually has the address `ws://127.0.0.1:18789`. Use a secure WebSocket address for a different computer. If OpenClaw requests device approval, approve the T3 device in OpenClaw. T3 keeps the connection credential on the selected computer. Its paired T3 clients share this binding according to their environment permissions and the permissions OpenClaw granted the device.

Each T3 environment connects to one Gateway. Its agents appear individually in **Bots** and in the sidebar. To create another, open **OpenClaw connection** (**OpenClaw Gateway** on mobile), choose **Add agent**, and enter a unique ID such as `research`. You can give it a display name in your language. Creating an agent requires Gateway administrator access and permission to configure the T3 connection.

Select an agent to open its main conversation. Its sidebar row only reflects activity in that conversation. **Needs you** appears when a question or approval is waiting. Otherwise the row shows **Running** while it is active, **Failed** for an unread failed or timed-out run, or the completed-thread frame for unread replies. Viewing the latest messages clears unread and failure indicators across connected devices. Activity in other conversations appears in **Sessions**, without changing the agent's sidebar row. On desktop and web, the right panel keeps **Files**, **Usage**, **Plugins**, **Automations**, **Memory**, **Skills** and **Sessions** as fixed tabs. On mobile, open the inspector from the conversation toolbar and choose one of the same pages from **Views**. The inspector sits beside the chat when there is room and opens as a sheet on smaller screens. Choose **Sessions** to switch conversations. The **+** beside the agent name or Sessions heading starts a new conversation. The main conversation starts pinned. Pin other conversations to keep them above the rest, which are ordered by most recent activity. **Show more** reveals ten older conversations at a time. **Show fewer** keeps pinned, currently open, running and unread conversations visible, along with those active in the past hour. Settle a conversation to hide it from the list. Expand **Settled** to restore it. Closing the panel returns to your draft. Your device renders OpenClaw’s Usage, Plugins and Automations pages, and your paired T3 host connects them to the Gateway. You can edit skills in the assistant’s workspace. Changing an assistant’s skill selection creates an explicit allowlist in OpenClaw, so newly installed skills can be enabled there as needed. Opening the same conversation on your phone restores its messages, current work and pending requests. If T3 could not identify the session when you started a draft, or OpenClaw replaced it, review the open conversation and choose **Use this session** before sending. Keep the T3 host and Gateway online for remote access. Use **Open control console** for OpenClaw's full settings. On a remote web browser, enter a reachable HTTPS control console address in the connection settings. The official console uses OpenClaw's own sign-in.

In **Files**, browse the current workspace or find a conversation attachment. Search by name, or filter to files OpenClaw changed or read. Open a file to preview or download it. To edit a text file, your T3 connection needs filesystem write permission and OpenClaw must grant administrator access. If the file changes elsewhere, the editor keeps your draft and asks you to reload.

In an existing conversation, type `@` and select an OpenClaw assistant to send the full message to that agent's main conversation. T3 includes the source project name, thread ID and environment ID. It does not start a separate project assignment, transfer attachments, change the working directory, or reuse the current model. The draft clears after the Gateway accepts the message. Open the agent's main conversation in **Bots** to follow its response. Existing project assignments remain linked to their source conversations. For a Gateway on another computer, use its secure WebSocket address. A forwarded loopback port is treated as sharing the T3 host’s folders.

### Chat with several OpenClaw agents

Install and enable the [T3 Collaboration channel](../../integrations/openclaw-t3-channel/README.md) on the OpenClaw Gateway. In **Bots**, create a Bot chat and select one or more existing OpenClaw agents. You can associate the chat with a project or keep it separate. On desktop and web, a project's **+** menu creates either a new Agent session or a Bot session bound directly to that project. Each agent has its own native OpenClaw session in the room; adding another agent keeps the existing sessions and shared conversation history.

Project Bot chats appear alongside ordinary sessions. Settle a chat to move it into the settled list, where you can restore it or send another message to reopen it.

In a multi-agent chat, choose the intended participants with their @ buttons or mention them in your message. **Paused** prevents new deliveries. Local Bots in an independent chat use the tools configured in OpenClaw, including any connected MCP servers. A project chat supplies the project and environment IDs so a Bot can start coding sessions in that project. Worker discussions and messages delivered to linked environments remain tool-disabled.

To collaborate around work that already exists, open the Worker's Bot room and invite agents there. Their replies and suggestions appear alongside Worker results; the original Worker remains available for your own messages and controls. T3 automatically sends each proposed instruction to its linked Worker without a separate confirmation. The room keeps the instruction's delivery state, result and any failure detail in its history. Removing an agent or archiving the room stops future deliveries. You can restore an archived room to continue the discussion.

If another T3 environment is linked with operating access, you can also invite agents from its authorized Gateway. That Gateway needs the collaboration plugin too. A disconnected Gateway keeps local messages and pending delivery state; an unrecoverable discussion outcome appears as a notice so you can decide whether to send a new message.

## Keep instructions, memory and files in the bot's workspace

Open the bot and select **Files**. The path at the top is under `bots/` in the environment's T3 home. The default T3 Chunqiu installation keeps these folders in `~/.t3-chunqiu/bots/`. On desktop or web, **Open folder** opens it on that machine. You can also browse and edit Markdown or text from a connected client. The workspace keeps its path when the bot is renamed.

| File or folder              | What belongs there                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `IDENTITY.md`               | The bot's standing identity, initialized from its name.                                       |
| `SOUL.md`                   | The responsibilities shown in the bot's settings.                                             |
| `USER.md`                   | Your preferences and long-term instructions for this bot.                                     |
| `MEMORY.md`                 | Short notes shared across this bot's projects.                                                |
| `memory/`                   | Longer Markdown topics, such as `release.md`.                                                 |
| `memory/journal/YYYY-MM.md` | Completed work and its result, with a pull request reference when available.                  |
| `memory/archive.md`         | Facts that were removed, merged or moved into a topic.                                        |
| `projects/<project>/`       | A project's own `MEMORY.md` and `memory/` topics. The file browser displays the project name. |
| `files/`                    | Reference files and work you want to keep with the bot.                                       |
| `AGENTS.md`, `CLAUDE.md`    | Instructions for agents using the home workspace. You can customize them.                     |

Edit the files in your editor or under **Memory**. A bot starts a conversation with its identity, responsibilities, owner preferences, shared notes and the current project's notes. In an ongoing conversation it receives changes on the next turn. Ask the bot to search memory to find a topic, a journal entry or a past assignment. Conflicting external edits keep the editor's copy in place and save the other text under `recovered/`.

Existing bots receive their saved instructions and notes on upgrade. Home chat runs in the bot's own directory, while project assignments continue in their destination project or worktree. If the old home chat used a temporary folder, open **Files → Previous home chat** after opening the new home to revisit it. Archiving or deleting a bot leaves its workspace files on disk.

## Follow an assignment

Open a work item for its instructions, current state and result. **Open execution thread** takes you to the original conversation, including any tool approval or question. Follow-ups on the same version can continue in that thread. When the work has another completion condition, the item can keep waiting after its agent finishes.

Under **Memory**, choose a scope and a document. Changes a bot makes during a conversation take effect immediately. **Version history** lets you restore a saved revision. In the archive, **Restore fact** adds a single line back to its source document. Review and tidy-up each have a switch and a **Run now** action in the memory panel. Review extracts durable facts from finished work and recent Home conversations. Tidy-up merges duplicates and archives obsolete facts. Both use the bot's configured provider subscription. The host writes the monthly journal automatically whenever a work item completes, with zero model calls.

**Automations** lets you schedule a daily assignment in the environment's time zone. **Settings → Scheduled tasks** also supports other schedules and webhook destinations. Pausing a bot holds queued launches. You can still open its existing work and cancel it. Archive the bot to move it out of the active directory. From the archived bot's settings, **Delete bot data** shows what will be removed and lets you keep its execution threads.

## Connect apps

Use **Connectors** in a bot's workspace to bind GitHub, Gmail, Slack, Notion, Linear, Google Calendar or Composio through a streamable HTTP MCP endpoint. Enter the endpoint and optional bearer token, or configure the corresponding `GITHUB_MCP_URL`, `GMAIL_MCP_URL`, `SLACK_MCP_URL`, `NOTION_MCP_URL`, `LINEAR_MCP_URL`, `GOOGLE_CALENDAR_MCP_URL` or `COMPOSIO_MCP_URL` on the server with the matching `*_MCP_TOKEN` as needed. The Composio hub can also use `COMPOSIO_API_KEY`. Use an endpoint authorized for the intended account and resource scope; obtain OAuth access through the corresponding connector service. Credentials stay in the environment's secret store.

After saving, select **Check connection** to discover the remote tools. A new binding is read-only; only tools whose MCP server declares them read-only are available. If you enable write requests, review the exact tool and arguments under Connectors and approve or reject each request. The provider's own approval policy still applies. Reconnect to change credentials or permissions; Disconnect revokes the bot's binding and rejects pending writes. A request with an unknown external outcome is not retried automatically. Confirm its status in the external service before requesting it again.

GitHub App pull request intake and publication are separate from the bot's outbound MCP connection.

## Connect GitHub

An administrator can connect an installed GitHub App under **Automations → GitHub**. Select the T3 project with the matching GitHub.com remote. Enter the repository, App ID, installation ID and the app's private key. Grant the installation access to the selected repository, with read access to contents, metadata, checks and commit statuses, and write access to pull requests. The app's private key stays on the environment. GitHub comments appear under the app's bot account.

The environment checks for new or updated pull requests and authorized mentions using outbound HTTPS. The first sync starts at connection time. The last successful sync shows how far it has caught up after being offline. Deleted comments and intermediate versions of a force-pushed branch may already be gone when it reconnects. With several bots on the same repository and installation, a mention can select a particular one with `/bot <bot id>`.

For faster updates, configure the GitHub App webhook with **Copy webhook address** and **Copy signing secret**, JSON content, and the pull request, issue comment, check run, check suite or status events you need. If the environment gives you a path, use it with your reachable HTTPS origin. T3 Connect can provide a public address and supports opt-in [offline webhook holding](project-settings.md#webhook-automations).

Under **Text-only review**, you can explicitly authorize the official OpenAI or Anthropic API for a Codex or Claude model selected for this bot and project. This key is billed by that API. The request contains the verified diff and the bot’s role and scoped notes. The model has no local tools, file access or access to host credentials. Changing the selected model requires reauthorizing text review.

Incoming work waits under **Needs you** when its provider cannot guarantee a text-only review with no host tools, files or credentials available to the model. Read the request before choosing **Start review**. A change to the base or head commit starts a new review version within the same item. Review the exact commit and comment draft before choosing **Publish to GitHub**. Automatic publication after CI passes is a separate setting for each binding. If GitHub may have received a comment but the reply was lost, use **Check published comment** to look for the original before deciding what to do next.
