# Bots

A bot keeps a set of instructions and project notes on one T3 Code environment. Each assignment gets a work item that you can follow through execution, questions and delivery. The server can keep working after you close the app.

## Create a bot and give it work

Open **Bots** in the sidebar or command palette on web or desktop, or in the workspace tabs on mobile. Choose **New bot**, name it, describe its responsibilities and select the projects it can use. The bot can inherit the destination project's model. Set a permission ceiling and choose the maximum number of concurrent tasks. When you name required skills, the server checks their availability in the chosen project and provider before starting.

Open the bot, choose a project and assign a task. Choose **New worktree** for changes that need a separate checkout. In a project conversation, type `@`, select the bot, then review the message and attachments to hand over. The source conversation links to the work item. A bot can serve several repositories while each execution thread stays in its own project.

Use **Home chat** to talk to the bot about its responsibilities. The sidebar shows up to five pinned or recently used bots. **View all bots** opens the searchable directory. A project's sidebar menu can show its bot threads, and you can pin one you visit often.

## Follow an assignment

Open a work item for its instructions, current state and result. **Open execution thread** takes you to the original conversation, including any tool approval or question. Follow-ups on the same version can continue in that thread. When the work has another completion condition, the item can keep waiting after its agent finishes.

Under **Memory**, choose shared notes for rules that apply everywhere or choose a project for repository-specific notes. You can edit Markdown, review a bot's proposed changes or restore an earlier revision. Save an imported Markdown draft to apply it. Another device's edit makes an older save ask you to reload. New bot sessions load the saved instructions and the notes for their project.

**Automations** lets you schedule a daily assignment in the environment's time zone. **Settings → Scheduled tasks** also supports other schedules and webhook destinations. Pausing a bot holds queued launches. You can still open its existing work and cancel it. Archive the bot to move it out of the active directory. From the archived bot's settings, **Delete bot data** shows what will be removed and lets you keep its execution threads.

## Connect GitHub

An administrator can connect an installed GitHub App under **Automations → GitHub**. Select the T3 project with the matching GitHub.com remote. Enter the repository, App ID, installation ID and the app's private key. Grant the installation access to the selected repository, with read access to contents, metadata, checks and commit statuses, and write access to pull requests. The app's private key stays on the environment. GitHub comments appear under the app's bot account.

The environment checks for new or updated pull requests and authorized mentions using outbound HTTPS. The first sync starts at connection time. The last successful sync shows how far it has caught up after being offline. Deleted comments and intermediate versions of a force-pushed branch may already be gone when it reconnects. With several bots on the same repository and installation, a mention can select a particular one with `/bot <bot id>`.

For faster updates, configure the GitHub App webhook with **Copy webhook address** and **Copy signing secret**, JSON content, and the pull request, issue comment, check run, check suite or status events you need. If the environment gives you a path, use it with your reachable HTTPS origin. T3 Connect can provide a public address and supports opt-in [offline webhook holding](project-settings.md#webhook-automations).

Under **Text-only review**, you can explicitly authorize the official OpenAI or Anthropic API for a Codex or Claude model selected for this bot and project. This key is billed by that API. The request contains the verified diff and the bot’s role and scoped notes. The model has no local tools, file access or access to host credentials. Changing the selected model requires reauthorizing text review.

Incoming work waits under **Needs you** when its provider cannot guarantee a text-only review with no host tools, files or credentials available to the model. Read the request before choosing **Start review**. A change to the base or head commit starts a new review version within the same item. Review the exact commit and comment draft before choosing **Publish to GitHub**. Automatic publication after CI passes is a separate setting for each binding. If GitHub may have received a comment but the reply was lost, use **Check published comment** to look for the original before deciding what to do next.
