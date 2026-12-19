# Outside agents

Agents that Bottega did not start can work with an environment through its MCP
server. They can read projects and threads, start and message threads, and
check which providers and models are available. This covers Claude Code or
Codex in your own terminal, ChatGPT, and bots that support MCP. Each agent signs
in once, and you choose what it may do.

## Add Bottega to an assistant app

Open the command palette (`Cmd/Ctrl+K`) and choose **Use Bottega in another
app (MCP)**, or use the button in **Settings → Sharing & access**. Pick the
app and follow its setup instructions. The app needs to reach the address in the
wizard. A build with Bottega Connect uses that service to give cloud apps an address.
A build without it uses the environment's HTTPS address, including one from
[Tailscale HTTPS](./remote-access.md#tailscale-https), or a loopback address for an
app on the same machine. To reach your other machines through the same
connection, turn on **Linked environments** in Labs and
[link them](./remote-access.md#link-another-environment).

For a direct connection, choose the access level in the wizard and paste its
code into the sign-in page the app opens. A code works once, for 5 minutes, and
approves only that level. When the app connects through Bottega Connect, the sign-in
page lets you choose the level and approve with your Bottega Connect account if the
environment supports it. Otherwise use the code from the wizard.

For an app that is not listed, choose **Something else…**, add a remote MCP
server with OAuth in that app, and paste the URL. Apps that require their own
client ID cannot connect.

## Get the MCP URL

On a headless host, run `bottega mcp url` to print the running server's MCP
endpoint (or `bottega mcp url --json` for JSON output).

In **Settings → Environments**, open a saved environment's menu and choose
**Copy MCP URL**. The URL is the environment's address followed by `/mcp`, for
example:

```text
https://<environment-address>/mcp
```

When Bottega Connect serves the environment, the copied URL is its Bottega Connect
address, which agents can reach from anywhere. Otherwise it uses the route this
device is connected over, so an agent on the same device can reach it.

- **An agent on your own computers** can use `localhost` on the host, Bottega
  Connect, or any `https` address, such as
  [Tailscale HTTPS](./remote-access.md#tailscale-https). Signing in sends the
  agent's credentials to the environment, and agents only do that over `https`
  or to `localhost`. A plain-`http` LAN or Tailscale address, like
  `http://100.x.y.z:3773`, lets an agent find the environment but not finish
  signing in.
- **An agent on your tailnet** can use the environment's Tailscale HTTPS address
  wherever it runs. A hosted agent outside your tailnet needs a public HTTPS
  address, such as the environment's Bottega Connect address.

## Approve a sign-in

The first time an agent connects, it opens a sign-in page. When the agent
reaches the environment through Bottega Connect, the page opens on the Bottega web
app: sign in with the Bottega Connect account the environment is linked to and
approve there, without a code. Otherwise the page opens on the environment.
Either page names the agent and where its access goes:

- For an agent on your computer, approval returns to a `localhost` address on
  the computer that opened the page.
- For a hosted agent, approval goes to that service, such as `chatgpt.com`.
  Anyone who runs that service gets the access.

Only approve a sign-in you just started. On the environment's own page, enter a
code from **Use Bottega in another app (MCP)**, **Settings → Sharing & access**,
or `bottega auth pairing create` on the host. A browser already signed in to the
environment with permission to manage access can approve without a code. On the
web app, **Use a sign-in code instead** opens the environment's own page.

A code from **Use Bottega in another app (MCP)** already carries the level you
picked there. With another code, choose what the agent may do here: **Auto** is
selected by default, or the closest lower mode allowed by your organization’s
policy. Approving without a code starts at **Read only**:

- **Read only** lets the agent read projects and threads and see
  the available providers and models. It cannot change anything.
- **Supervised** through **Full access** also let it start, message and stop
  threads in every project. A thread it starts or steers cannot run with more
  permissions than the mode you chose. [Workflow runs](workflows.md) choose
  their own modes, so only **Full access** (or the highest mode your
  organization's policy allows) can start, answer, resume or cancel them,
  change what workflows store, or read webhook paths. Lower modes can still
  read runs.

## What outside agents can call

Some tools only work for an agent running inside a Bottega thread, because they act
as that thread: subagents, secret requests, rendered HTML, the browser preview,
devices, and worktree handoff. They still appear in an outside agent's tool
list, but calling one returns an error saying it needs an agent running inside
Bottega.

- To hand off work, start a thread with `bottega_thread_launch`, then follow it with
  `bottega_thread_wait` or `bottega_thread_read`, instead of `create_threads` or
  `delegate_task`.
- Tools that default to the caller's own project or thread need an explicit
  `projectId` or `threadId`.
- If a launch reply is lost, call `bottega_thread_list` from the same session
  with the original `clientRequestId`, project and environment. For Scratch,
  use `allProjects: true`. The list can be empty while the launch is still in
  flight. Retrying `bottega_thread_launch` can start work if the first request
  never arrived.
- To list threads across projects, call `bottega_thread_list` with
  `allProjects: true`, or use `bottega_thread_search`.

## Claude Code

```sh
claude mcp add --transport http t3 https://<environment-address>/mcp
claude mcp login t3
```

`claude mcp login` opens the sign-in page in your browser. On a machine
without a browser, add `--no-browser`, open the printed URL elsewhere, and
paste the final URL back when asked. `claude mcp list` shows `bottega` as connected
once you approve.

## Codex

```sh
codex mcp add bottega --url https://<environment-address>/mcp
codex mcp login t3
```

`codex mcp login --no-browser` prints the sign-in URL instead of opening it.
`codex mcp list` shows `bottega` with OAuth once you approve.

## ChatGPT

Add the environment as a custom MCP app in ChatGPT's apps settings:

1. Create a new app or plugin with a custom MCP server.
2. Set the server URL to `https://<environment-address>/mcp`, using the Bottega
   Connect address.
3. Choose **OAuth** for authentication. ChatGPT discovers the rest; you do not
   need a client ID or secret.
4. Create the app, then approve the sign-in page that opens.

## Other agents and bots

Any agent that supports remote MCP servers over HTTP with OAuth can connect. Give
it the MCP URL and choose OAuth, and the agent finds the sign-in settings itself.
Agents without OAuth support cannot connect.

A bot that supports MCP Events (`io.modelcontextprotocol/events`) can learn
when something happens without reading threads over and over: a turn ended, an
agent waits on a person, a guest asked something, a watched pull request woke
its thread. [Workflow runs](workflows.md) are events too: a run started, paused,
resumed or ended, or waits on a person. A bot can poll, stream, or receive each
event type by webhook, narrowed to projects and threads or to workflows and
runs; runs another run started are left out unless asked for, as subagent
threads are, and narrowing thread events to a run picks out its agent steps.
The environment keeps its latest 1,000 milestones in memory, so a bot that was
away longer, or reconnects after a restart, is told some may be missing and
should reread what it cares about. Webhooks go only to public `https` addresses,
a subscription lasts at most an hour before the bot must renew it, and signing
the bot out ends its subscriptions. To test with a receiver on your own machine
or network, start the environment with `BOTTEGA_MCP_WEBHOOK_ALLOWED_HOSTS` set to
its host names, for example `localhost,127.0.0.1`; those hosts may also use
plain `http`.

## Scripts on the host

On the machine that runs the environment, `bottega thread` uses the same tools
without a sign-in:

```sh
id=$(bottega thread start . "Find why the tests are slow")
bottega thread send "$id" "Now fix it" --wait
bottega thread show "$id"
bottega thread list
```

`.` means the project that contains the current folder, or a git worktree of
its repository; a project id also works. A new thread uses the project's
default model and permission mode, and runs in the project folder unless you
pass `--worktree <base-branch>`. Its title is the message's first line, or
`--title`; add `--generate-title` to have it named from the message, as threads
started in the app are. `send` never interrupts: a busy thread gets the message
as its next turn. Pass `-` as the message to read it from stdin.

To choose the model, pass `--provider <instance-id> --model <slug>`. Add
`--option id=value` for each model option. For reasoning effort, Codex uses
`--option reasoningEffort=high`, while Claude uses `--option effort=high`.
Option ids and allowed values depend on the provider and model; use those
reported by `orchestrator_capabilities`. `true` and `false` set on/off options.

`--wait` prints the agent's reply. It exits 1 when the run fails or stops, and
2 when the agent waits for an answer you give in the app. Add `--json` for a
result that always includes the thread id.

## Remove an agent

Approved agents appear under **Settings → Sharing & access** like other clients.
Revoke one there to cut off its access immediately. A sign-in lasts 30 days;
after that the agent asks you to approve it again.
