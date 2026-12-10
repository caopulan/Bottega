# Install Bottega

Bottega runs coding agents on your computer and lets you control them from its
desktop, web, or mobile app. Set up the machine where the agents will work first.

## Requirements

You need an installed, authenticated provider before starting a thread. You can
launch Bottega and configure providers afterwards.

## Desktop, web and command line

See the [Bottega releases](https://github.com/caopulan/bottega/releases) for available artifacts. To build from a checkout, follow the [development guide](../operations/00_development.md). Run `pnpm dev` for a local server and web client or `pnpm dev:desktop` for Electron. The packaged command is `bottega`.

## Mobile app

Follow the [mobile development guide](../internals/13_mobile-development.md) to build your own iOS or Android client. Pair it with your server using the [remote access guide](remote-access.md).

## Providers

Open **Settings → Providers** in the web or desktop app, select the environment,
and enable the provider you want. Installation, login, and configuration belong
to that environment's machine, even when you connect from a phone or another
computer.

| Provider            | Install and authenticate                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex               | [Connect with ChatGPT](./providers-codex.md#connect-with-chatgpt), or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`. |
| Claude              | Install [Claude Code](https://claude.com/product/claude-code), then run `claude auth login`.                                                              |
| Cursor              | Install [Cursor CLI](https://cursor.com/cli), then run `agent login`.                                                                                     |
| Grok Build          | Install [Grok Build CLI](https://x.ai/cli), then run `grok login`.                                                                                        |
| Kiro                | Install [Kiro CLI](https://kiro.dev/docs/cli/), then run `kiro-cli login`.                                                                                |
| OpenCode            | Install [OpenCode](https://opencode.ai), then run `opencode auth login`.                                                                                  |
| Antigravity         | Install and sign in with Google from Bottega's provider settings.                                                                                         |
| Pi                  | Install [Pi](./providers-pi.md#set-up-pi) with Node.js 22.19 or newer, then run `pi` and `/login`.                                                        |
| Muse Code           | Install [Muse Code](https://dev.meta.ai/docs/muse-code) on the server, run `muse login`, then enable it in Settings → Providers.                          |
| fx                  | Install [fx](https://fx.sh) with `curl -fsSL https://fx.sh/setup.sh \| bash`, then run `fx login`.                                                        |
| ACP Registry agents | Add GitHub Copilot and other [ACP agents](./providers-acp.md#add-an-agent) from **Settings → Providers → Add provider → Show more**.                      |

Provider CLIs must be on the server's `PATH`. If Bottega cannot find one, set its
**Binary path** in provider settings, especially when using a version manager.
Cursor's executable is `cursor-agent`, although its login command is
`agent login`. Codex connected through ChatGPT and Antigravity can use their
managed runtimes without a `PATH` entry.

Bottega warns when a provider version has known compatibility problems with your
release. Check **Settings → Providers** on that environment for the recommended
version or range. When its package manager supports installing a specific version,
you can install the recommendation there. Otherwise use the provider's installer
on the environment's machine. An unlisted version is unverified.

When a provider CLI is behind its latest release, its provider card shows the
available version. **Update now** runs the installer that owns the CLI
(Homebrew, mise, or a global npm, pnpm, Yarn, Bun, Volta, or Vite+ install), or
the CLI's own update command when Bottega cannot tell. Claude, Codex, and
OpenCode installs Bottega cannot identify stay manual: update them through the
installer you used. Bottega runs `mise upgrade`
only for a tool your mise config requests as `latest` when the provider's binary
path is a mise shim or under the tool's `installs/<tool>/latest` link; update a
pinned version, or a path into one version's directory, through mise yourself.
Update a CLI installed with Nix through Nix.
Cursor and Antigravity update with Bottega. Homebrew and Chocolatey installs
compare against the version their package manager offers, which can trail the
npm release; update Claude installed with Chocolatey through Chocolatey.

The managed runtimes for Antigravity and for Codex connected through ChatGPT
first install the release Bottega tested. When Bottega finds a newer compatible
release, their setup in **Settings → Providers** offers an update.

Add another provider instance for a separate account or configuration. Each
instance can have its own environment variables, such as API keys or a custom
base URL. Mark secret values as sensitive; after saving, Bottega does not display
their original values.

For provider-specific setup and accounts, see [Codex](./providers-codex.md),
[Claude](./providers-claude.md), [OpenCode](./providers-opencode.md),
[Antigravity](./providers-antigravity.md), [Kiro](./providers-kiro.md),
[Pi](./providers-pi.md), [Muse Code](./providers-muse.md), [fx](./providers-fx.md), and
[ACP Registry agents](./providers-acp.md).

### Provider check timeouts

If a provider works in its CLI but Bottega reports a timeout while checking it,
allow more time in the Bottega server's environment. For example, give Codex and
Claude readiness checks 60 seconds:

```bash
BOTTEGA_CODEX_PROBE_TIMEOUT_MS=60000 BOTTEGA_CLAUDE_PROBE_TIMEOUT_MS=60000 bottega serve
```

For a remote environment, set these on the machine running the Bottega server.
Keep them in your launcher or service configuration to retain them across
updates, then restart the server. For systemd, add
`Environment=BOTTEGA_CODEX_PROBE_TIMEOUT_MS=60000` under `[Service]` in a service
override, reload systemd, and restart the service. Provider instances can also
set their own overrides in Settings → Providers.

Each variable extends that provider's readiness-probe deadlines; a phase whose
default is already longer keeps its default. Providers with several phases can
take longer than one deadline in total. Values must be whole milliseconds no
greater than 2147483647; unset or invalid values keep the defaults.

| Provider            | Environment variable                    |
| ------------------- | --------------------------------------- |
| Codex               | `BOTTEGA_CODEX_PROBE_TIMEOUT_MS`        |
| Claude              | `BOTTEGA_CLAUDE_PROBE_TIMEOUT_MS`       |
| Cursor              | `BOTTEGA_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity         | `BOTTEGA_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Grok                | `BOTTEGA_GROK_PROBE_TIMEOUT_MS`         |
| Kiro                | `BOTTEGA_KIRO_PROBE_TIMEOUT_MS`         |
| fx                  | `BOTTEGA_FX_PROBE_TIMEOUT_MS`           |
| Pi                  | `BOTTEGA_PI_PROBE_TIMEOUT_MS`           |
| Muse Code           | `BOTTEGA_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode            | `BOTTEGA_OPENCODE_PROBE_TIMEOUT_MS`     |
| ACP Registry agents | `BOTTEGA_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

Longer deadlines also take longer to report a stalled check. These overrides
cover readiness and discovery, including OpenCode server startup. Usage and
config enrichment retain their own shorter limits. Turn execution, package
installation, update checks, and shutdown limits keep their existing behavior.

## Next steps

- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): choose when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Running in the background](./background-service.md): keep a host available.
- [Updating Bottega](./updating.md): update the app and connected servers.
- [Managed policy](./managed-policy.md): configure Bottega for everyone on a machine.
