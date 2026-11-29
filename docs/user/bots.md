# Bots

A bot keeps a set of instructions and project notes on one T3 Code environment. Each assignment gets a work item that you can follow through execution, questions and delivery. The server can keep working after you close the app.

## Create a bot and give it work

Open **Bots** in the sidebar or command palette on web or desktop, or in the workspace tabs on mobile. Choose **New bot**, name it, describe its responsibilities and select the projects it can use. The bot can inherit the destination project's model. Set a permission ceiling and choose the maximum number of concurrent tasks. When you name required skills, the server checks their availability in the chosen project and provider before starting.

Select a bot's name to open its persistent chat. Opening the workspace and browsing its panels do not start a model run; send a message to start the conversation. Open **Work items** to choose a project and assign a task. Choose **New worktree** for changes that need a separate checkout. In a project conversation, type `@` and choose **Mention bot** to refer to it or **Assign to bot** to review the message and attachments before submitting work. The source conversation links to the work item and its result. Bots can explicitly hand work to another bot bound to the same project; the source and target work remain linked.

The workspace's panels contain work items, memory, files, connectors, automations, and settings. The sidebar shows up to five pinned or recently used bots. **View all bots** opens the searchable directory. A project's sidebar menu can show its bot threads, and you can pin one you visit often.

## Keep instructions, memory and files in the bot's workspace

Open the bot and select **Files**. The path at the top is under `bots/` in the environment's T3 home. The default T3 Chunqiu installation keeps these folders in `~/.t3-chunqiu/bots/`. On desktop or web, **Open folder** opens it on that machine. You can also browse and edit Markdown or text from a connected client. The workspace keeps its path when the bot is renamed.

| File or folder           | What belongs there                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `IDENTITY.md`            | The bot's standing identity, initialized from its name.                                       |
| `SOUL.md`                | The responsibilities shown in the bot's settings.                                             |
| `MEMORY.md`              | Short notes shared across this bot's projects.                                                |
| `memory/`                | Longer Markdown topics, such as `release.md`.                                                 |
| `projects/<project>/`    | A project's own `MEMORY.md` and `memory/` topics. The file browser displays the project name. |
| `files/`                 | Reference files and work you want to keep with the bot.                                       |
| `AGENTS.md`, `CLAUDE.md` | Instructions for agents using the home workspace. You can customize them.                     |

Edit the files in your editor or use the settings and memory views. Each model turn receives current identity, responsibilities and shared memory as provider context. A project assignment also receives only that project's memory and a bounded excerpt of its recent work. The agent can look up complete documents, recent project activity, topics and the last twenty historical memory revisions as needed. A change to one project's notes does not enter another project's task briefing. Text-only reviews keep their existing tool-free context. If T3 and an external editor both changed a document before synchronization, the editor's copy stays in place and the pending T3 text is preserved under `recovered/`.

Existing bots receive their saved instructions and notes on upgrade. Home chat runs in the bot's own directory, while project assignments continue in their destination project or worktree. If the old home chat used a temporary folder, open **Files → Previous home chat** after opening the new home to revisit it. Archiving or deleting a bot leaves its workspace files on disk.

## Follow an assignment

Open a work item for its instructions, current state and result. **Open execution thread** takes you to the original conversation, including any tool approval or question. Follow-ups on the same version can continue in that thread. When the work has another completion condition, the item can keep waiting after its agent finishes.

Under **Memory**, choose shared notes for rules that apply everywhere or choose a project for repository-specific notes. You can edit Markdown, review a bot's proposed changes or restore an earlier revision. Save an imported Markdown draft to apply it. Another device's edit makes an older save ask you to reload. Subsequent turns take the current saved documents, including changes made in an external editor.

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
