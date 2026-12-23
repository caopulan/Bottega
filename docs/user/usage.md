# Usage and limits

Open **Usage** from the sidebar or the command palette, or press `mod+u` on web and
desktop when the terminal is not focused. Press it again to close Usage. Customize **Usage: Toggle** in
**Settings → Keybindings**.

On mobile, choose **Usage** in the workspace navigation.

## Read usage from the CLI

Run these commands on the machine hosting your Bottega server. Each prints one JSON object for the running local environment. Use `--base-dir /path/to/bottega-home` or `BOTTEGA_HOME` to select another local server.

```sh
bottega usage limits
bottega usage tokens
bottega usage cost --since 2026-09-01 --until 2026-09-26
```

`limits` reads cached quotas, counts duplicate accounts once, and reports remaining percentages, reset times, and when each account was checked. HTTP quotas appear under `quotaSources`. Check `notices` for failed readings. The command never refreshes providers or spends reset credits.

`tokens` and `cost` report daily totals by model. Each date defaults to today in UTC. Both dates are inclusive. Token totals count reasoning tokens once. Costs estimate what the same usage would cost at API rates. Check `unpricedRecords` for records with no known price. Before using `cacheSavingsUsd`, check whether `cacheSavingsStatus` is `complete`, `partial` or `unavailable`.

## Understand your usage

**Usage** combines Codex, Claude Code, Grok Build, OpenCode, Antigravity, Pi, Muse Code, and Cursor history
from your connected environments. It shows token use, cache savings, model breakdowns, and estimated API-equivalent
cost, split by token type and by speed. These estimates are not your subscription bill.
**Premium** is what Fast and Ultrafast requests cost above standard rates. Cost that cannot be
split, such as a provider-reported cost for a model without public rates, shows as **Other**.
Select a model under **Breakdown** to see its trend, cache hit rate, and cost per million tokens.

**Cache savings** compare cached and full input prices. A provider can report a total charge even
when those rates are missing. In that case, savings are **Unavailable**. A **partial** amount
covers only cached input with known rates.

Totals depend on the history available on each server. Grok turns without a saved completed-turn
record are missing from the totals.
Text generation (thread titles, commit messages, PR text, branch names and review guides) is not in
the totals for Codex or Claude Code 2.0.63 and newer, because those runs save no session history.

The server keeps scanned usage history for 92 days by default. Claude Code deletes its own
transcripts after 30 days, so for older Claude usage this history is the only record left. To keep
it longer, set `usageHistoryRetentionDays` in `<Bottega home>/userdata/settings.json` to a number of days
such as `365`, or to `"unlimited"`. Usage views still show at most 90 days. Lowering the value
prunes older history on the next refresh, and raising it again does not bring pruned history back.
While `settings.json` cannot be read, nothing is pruned.

OpenCode reads its SQLite database and older JSON history. Antigravity reads local conversation
databases, including T3-managed profiles. Set `OPENCODE_DATA_DIR` or `ANTIGRAVITY_DATA_DIR` on the
server to read a different data directory; comma-separated paths read multiple directories.

Cursor reads account usage from Cursor's API for the account you signed in with in T3 or set as
`CURSOR_API_KEY`. This includes headless Bottega sessions and desktop usage across machines; the same
account counts once across connected environments. T3 does not estimate missing tokens from
conversation text.

Usage includes each configured account's history, including disabled accounts. Custom homes follow
the account's home setting or its `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, or `GROK_HOME` environment
variable. Pi reads `~/.pi/agent/sessions`, or the `sessions` directory under
`PI_CODING_AGENT_DIR`. Set `PI_CODING_AGENT_SESSION_DIR` to read a different session directory.
To include sessions saved through `--session-dir` or Pi's `sessionDir` setting, set this environment
variable to the same directory. Pi includes recorded tool and summary costs under `Tools/summaries`.
Muse Code reads native session history, including child sessions, from the home reported by the
configured Muse CLI. Its environment settings, including `XDG_DATA_HOME`, apply. Models without
known prices still contribute tokens and appear as unpriced; set custom prices to estimate their cost.
Use absolute paths or `~/` paths in the account's environment settings; relative environment paths
depend on each project's working directory and cannot be reliably discovered by Usage. Accounts
sharing a history directory count once.

The server saves its first hostname in `<Bottega home>/usage-host-id`, so a recreated container keeps
its usage identity when Bottega home is persisted. Set `BOTTEGA_HOST_ID` to choose the identity
explicitly.

When your app and server support different providers, usage totals may cover only the providers
your app understands. Update the app to include newly supported providers.

On web and desktop, use the environment dropdown to filter costs, tokens, and limits. All
environments are selected by default. The dropdown shows which environments are still scanning;
results appear as each one responds, and figures still updating are dimmed. Cursor shows its last
saved totals first, then updates them when Cursor's API responds.

If recent work is missing or a new model shows no cost, refresh to rescan session history and
update model pricing.

## Use Token Flow

Open **Settings → Token Flow**. For local reports, select the environment that runs your agents
and enable its existing CLI or choose **Install CLI and enable**. Installation needs Node.js 20 or
newer and npm on that environment. Bottega keeps its copy separate from the system CLI. The
Token Flow desktop app is optional.

To sync several computers to your Token Flow account, use **Sync devices**.

1. Select a trusted host and choose **Sign in to Token Flow**. Approve the host in your browser.
   Administrators of that host can add devices for 90 days.
2. Return to Bottega. Select the online computers to connect and choose **Enable sync on selected
   devices**. Each installs the CLI if needed, gets its own credential and starts syncing.
   Existing sign-ins are kept. Enable collection separately for an already signed-in CLI.
3. To add another computer later, connect it to Bottega and select it here while the authorized
   host is online. You can retry failed devices separately.

**Revoke access** stops the host from adding devices. You can also revoke access from
[Token Flow](https://tokenflow.renaissancemind.ai/bottega/verify) if the host is unavailable.
Already connected devices keep syncing, even when the authorization expires. Sign out on an
individual device to disconnect it. Batch setup requires updated Bottega servers with administrative
access and the hosted Token Flow service.

Open **Usage → Token Flow** to see unified daily tokens, estimated cost, cache reads, and output
across all your devices in one dashboard. Linked accounts automatically combine usage from every
synced device in your Token Flow account, and any unlinked local environments connected to Bottega
are included alongside them. Use the **All devices** filter (or select a device under **Devices**)
to inspect a single machine, then choose **All devices** to return to the combined totals. Each report
uses Token Flow’s own sources and prices, which can differ from the other Usage tabs.

**Bots** breaks down OpenClaw and Hermes usage by bot (and Hermes profile/channel) across both
cloud-synced devices and local environments. When a device with local history is connected to
Bottega, select a bot to inspect its sessions.

**Projects** and **Sessions** cover local coding history (including Codex, Claude Code, Antigravity,
OpenCode, Pi, Gemini CLI, and other local agents) across your connected devices, or on the currently
filtered device. Bottega matches session IDs to threads across all providers first, then checks the
nearest enclosing project folder, and lets child sessions outside a project folder inherit their
parent thread’s project. Checkouts of the same Git repository or synced folder across connected
devices are combined into one project according to your project grouping settings; choose a project
to inspect its sessions across those devices. Project paths and session names stay out of Token Flow
cloud sync.

For individual sign-in, enable the CLI, choose **Connect this device only**, approve the device
in your browser and choose **Check approval**. Device sign-in keeps the Token Flow name in sync with the Bottega environment
name. With an API key, Token Flow identifies the device by name, so Bottega leaves that name alone
to avoid counting history twice.

Token Flow syncs automatically in the background: while the Bottega server runs, it checks for new
usage every 10 minutes and defers to an active Token Flow background collector. Use the **Refresh**
button on **Usage → Token Flow** (or pull to refresh on mobile) to sync active connected devices and
reload reports immediately, or use **Sync this device** under an environment in **Settings → Token Flow**
to trigger a single machine. Reports are cached for a minute; if a refresh fails, a cached report shows
its last update time.

**Pause automatic sync** and **Sign out** also affect the CLI and Token Flow app on this environment.
**Disable integration** stops only Bottega’s collection. **Remove CLI** removes only the copy Bottega
installed and keeps your login and data.

## Set custom model prices

On web or desktop, open the environment dropdown on **Usage**, then choose **Model prices** to add,
edit, or reset a model's estimated price. **Apply to** starts with your current Usage filter;
choose all environments or select individual destinations. Enter the exact model ID and USD
rates per million input and output tokens. You can enter any model ID, including models
without public pricing. When a model on **Usage** has no known price, select it under
**Breakdown** and choose **Set price** to open this table with that model added.

Cache read and cache write rates are optional and use the input rate when blank. Enter `0` for
tokens that are free. Saved prices replace automatic pricing for all of that environment's
history and are shared with clients connected to it. When environments have different prices,
cells show **Mixed**. Edit rates directly in the table, then choose **Save changes** to apply all
edited rows. Untouched cells keep each environment's rate. Select one environment to inspect its
prices. **Reset to automatic** marks a model's override for removal when you save; you can undo
it before saving.

To count one model as another, such as a preview model under its released name, enter the target
model ID under **Map to**. The mapped model no longer appears on **Usage**: its tokens and cost
move to the target model and use the target's price. Clear **Map to** or reset the row to show
the model on its own again.

Each destination reports whether the change saved. Offline or unavailable environments are
marked **Not saved**. Reconnect them and choose **Retry failed saves** to finish the same change
without writing again to environments that already saved. Changes are not queued after you close
the dialog.

## Show only some models

To count only some models, or to leave some out, add `usageModelFilter` to the server's
`settings.json` in its `userdata` directory, such as `~/.bottega/userdata/settings.json`:

```json
{
  "usageModelFilter": {
    "include": [{ "provider": "claude", "model": "orbit-1" }, { "model": "orbit-2" }],
    "exclude": [{ "model": "drift-9" }]
  }
}
```

`include` keeps only the listed models and `exclude` leaves the listed models out. `provider` is
one of `claude`, `codex`, `cursor`, `grok`, `opencode`, `antigravity`, `pi`, or `muse`; omit it
to match a model ID from any provider. Use the model ID that Usage shows without **Map to**, such
as a provider-prefixed ID for Pi. Filters apply before **Map to**, so a model you leave out is not
counted under its mapped name. Usage applies each environment's own filter. Remove the setting to
show every model again.

If the setting is invalid, Usage ignores it and shows every model, and the next save of any other
setting removes it from `settings.json`.

## Track subscription limits

**Usage → Limits** shows a card for each subscription account. Each card uses the account’s
configured name and shows its remaining quota and reset time for each reported window. The tick
on a bar marks the percentage of time left in that window. Tap a window, or hover on web and
desktop, for its exact reset time, plan, and sign-in locations. Codex and Claude accounts with
banked reset credits also offer **Use reset** in the details. Claude resets are available on
platforms where the server can access the login outside the macOS Keychain.

The top of the web and desktop sidebar shows each account’s weekly balance. Select or hover
over an account there to see its details.

The same account signed in on more than one environment, or reported by a hub as well, counts once.
Filter with the environment dropdown to see what a single machine has.

When a Claude or Codex account has no overall weekly quota left, its session window
shows 0% left. The next refill depends on both reset times: an exhausted session must also reset,
and a partly spent session may only regain its unused portion when the week resets. Missing or
stale reset times have no refill estimate; refresh Limits for a new reading. Claude's
model-specific weekly allowances keep their reported values.

Opening Limits checks the selected connected environments automatically. Each client waits at
least five minutes between automatic checks of an environment, including after a failed check.
If a window still looks stale, refresh Limits to re-check every provider and hub.

Pick `/usage-limits` from the composer's command menu, or send it as a message, to check the
current model's limits without leaving the conversation. The result opens above the composer and
closes when you dismiss it or send your next message. It uses the same snapshot as **Usage → Limits**, so it does not run the agent or refresh
anything. The command is offered only for providers that appear under **Usage → Limits**.

To keep them in view on web and desktop, turn on **Usage limits** in **Settings → Appearance → Thread details**, or right-click the thread details card.
The bottom of the thread details card then shows how much is left in each limit window of the
current provider account. Some windows, such as a weekly Opus limit, count only one model. Hover a
row to see when it resets and your pace. The **Context** row shows the thread's
context use against the model's limit. A tick on the bar marks where the provider compacts
automatically, when it reports that point. Click it to browse requests, inspect tool results, or see the usage breakdown in the sidebar.

OpenCode Go reports its session, weekly, and monthly allowance when OpenCode runs locally in
the environment. T3 cannot report limits for external OpenCode servers because their credentials
belong to the remote server. Limits need an OpenCode Go API key, or an OpenCode Console connected
in OpenCode with an API key. A Console browser sign-in alone does not report them. You can also add
your Go API key as `OPENCODE_API_KEY` in the OpenCode instance's **Environment variables**, then
refresh provider status. Cursor reports
its monthly allowance, including separate Auto and API usage, for `CURSOR_AUTH_TOKEN` when it is set,
otherwise for the account you signed in with in T3 or set as `CURSOR_API_KEY`.
Sign-in and API keys report limits only with Cursor's default API endpoint. If you configure a custom
Cursor endpoint, use an explicit `CURSOR_AUTH_TOKEN` for limits.

Grok reports the remaining subscription allowance and reset time for its current billing period
after signing in with `grok login`. Explicit `XAI_API_KEY` connections and custom authentication
or endpoint configurations do not report subscription limits.

Muse Code reports its session and weekly windows and its tier once the Muse CLI has run in a thread.
Until then it shows no limits. Readings are not kept across a server restart.

Kimi Code shows the five-hour, weekly, and monthly subscription limits its account reports. Sign in
with Kimi Code on the connected environment, then open **Usage → Limits** or use `/usage-limits`
in a Kimi thread. T3 queries the signed-in CLI for each enabled Kimi Code instance. These readings
also include usage from other clients on the same membership.

API-key accounts may not report subscription limits. This also applies to Claude connections
using a proxy through `ANTHROPIC_AUTH_TOKEN`.

## Connect a CLIProxyAPI hub

To see the accounts on a hub, open **Settings → Providers → Usage providers → Add hub**. Choose the
environment that will connect to the hub and enter its URL and management key.

The hub's Codex, Claude, xAI (shown as Grok) and Antigravity accounts appear under **Usage → Limits**;
accounts for other providers are not read. Codex accounts show banked reset credits; select an
account and choose **Use reset** to redeem one. No hub plugin is required.

This connection supplies usage information; configure
the provider separately to send agent requests through the hub. A thread uses the hub's limits and
reset times only when its provider's endpoint has the same address as the hub, for example
`http://127.0.0.1:8317` for both. Remove the hub from the same settings section when you no longer
need it.

## Connect an HTTP quota source

In **Settings → Providers → Usage providers → Add HTTP source**, choose the environment that can
reach your quota server and enter the full endpoint URL. If the endpoint requires authentication,
supply a bearer token. The selected Bottega environment sends a read-only GET with
`Accept: application/json` and shows the result in **Usage → Limits**.

Return JSON in this format, with stable IDs for accounts and their windows.

```json
{
  "version": 1,
  "accounts": [
    {
      "id": "primary",
      "label": "My coding plan",
      "providerInstanceId": "work-codex",
      "windows": [
        {
          "id": "monthly",
          "kind": "monthly",
          "label": "Monthly budget",
          "usedPercent": 35,
          "resetsAt": "2026-12-01T00:00:00Z"
        }
      ]
    }
  ]
}
```

Set `kind` to `session`, `weekly`, `monthly`, or `other`. Use a percentage from 0 to 100 and
omit `resetsAt` when the reset time is unknown. Your quota server handles the upstream provider
credentials and APIs. Set the optional `providerInstanceId` to the exact instance ID configured for that environment
in **Settings → Providers**. The account’s quota windows then appear in the
thread details usage card on web and desktop when that instance is selected. Accounts without
a binding still appear in **Usage → Limits**.

## Subscription usage widget

Add **Subscription usage** from your iOS or Android widget gallery to see the remaining reported
provider quotas. Tap it to open **Usage → Limits**; on Android this works while Bottega is running in
the background, otherwise open the app from the launcher. On iOS, use **Edit Widget** to choose
Session, Weekly, or both for each provider. Reopen T3 to refresh expired readings. The iOS widget retains its last observed numbers and marks
expired readings for refresh.

## Keyboard shortcuts

On web and desktop, open Usage from the command palette. While on Usage,
press `C`, `T`, `L`, or `F` for Cost, Tokens, Limits, or Token Flow while not typing in a field.
Use `Ctrl+Shift+1/2/3/4` (`Cmd+Shift+1/2/3/4` on macOS) for the past
24 hours, 7 days, 30 days, or 90 days. Token Flow uses today for the first period. Period shortcuts do nothing on Limits.
Press `Escape` to return to the previous page. Customize these shortcuts in
**Settings → Keybindings**.
