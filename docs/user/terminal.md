# Terminal

## Choose a shell

Set `BOTTEGA_TERMINAL_SHELL` in the environment that launches the Bottega server
to choose the executable used for new terminals. Use an executable name or its
full path, without surrounding quotes or command-line arguments. An unset or
blank value keeps the platform default. If the executable cannot be started,
Bottega tries its usual fallback shells.

On Windows, to use Git Bash from a standard Git for Windows installation, run
this in PowerShell:

```powershell
[Environment]::SetEnvironmentVariable('BOTTEGA_TERMINAL_SHELL', 'C:\Program Files\Git\bin\bash.exe', 'User')
```

Fully quit Bottega, then reopen it from the Start menu and create a new terminal.
If the app still inherits the old environment, sign out of Windows and sign in
again. Git Bash starts as an interactive login shell. Use `bin\bash.exe`, not
`git-bash.exe`, which launches a separate terminal window.

To restore the default, remove the variable with the same command using `$null`
as its second argument, then restart Bottega.

This setting belongs to the machine hosting the server, including when you
connect from another device. It does not change provider-run commands or the
shell used by automatic project setup and settle scripts.

## Links that open a browser

On Linux, a command such as `gh auth login --web` or a dev server with
`--open` can open a web page directly in the current thread. This works
with commands that honor the `BROWSER` environment variable.

- On a standalone server, the page opens in a new tab in the thread's
  built-in browser, even when you connect from another device.
- On a desktop app's server, **Settings → Browser → Open links in** chooses
  between the system browser (the default) and the thread's browser.

You can also run `bottega browser open <url>`. Outside a thread, for non-web
links, or if the server is unavailable, the command tries the host's default
browser. If neither browser can launch, the terminal shows the URL.

Bottega keeps any `BROWSER` value you set, including an empty value. You can
override it in your shell profile or in the provider instance's environment.
Commands keep their usual behavior on macOS and Windows, and when the Linux
data directory path contains spaces or shell metacharacters.

## Terminal history

Each terminal keeps up to 5,000 lines and 8 MiB of scrollback on its environment
server. Bottega removes the oldest output when either limit is reached. A long
line can be shortened at the start. New terminal output is not truncated.

These limits apply when you reconnect and when Bottega restores saved terminal
history. A client can show less scrollback than the server keeps.

On web and desktop, use Shift+PageUp and Shift+PageDown to read scrollback
without leaving terminal input. Ctrl+Shift+Home and Ctrl+Shift+End jump to the
start and latest output; use Cmd instead of Ctrl on macOS. Full-screen terminal
programs keep these navigation keys.

To copy all retained output, choose Select all in the terminal's context menu,
then copy. Cmd+A on macOS and Ctrl+Shift+A elsewhere select the same output.
Ctrl+A still moves to the beginning of shell input on Windows and Linux.
Jump to latest in the context menu returns to the current output.

While a terminal is focused, use `Cmd+Shift+]` for the next terminal and `Cmd+Shift+[` for
the previous one on macOS. On Windows and Linux, use `Ctrl+Alt+]` and `Ctrl+Alt+[`. Cycling
wraps through tabs and split panes in the focused drawer or right panel. Rebind these
shortcuts in Settings > Keybindings.

On iPhone and iPad, long-press the terminal to paste or to choose Select Text.
Select Text shows the visible output, where you can copy text or tap a link.

## fish

Bottega starts fish with `no-query-term`, avoiding startup waits for terminal
replies. This disables optional fish features that depend on those replies.
Bottega's exported `fish_features` also hides any universal flags you set with
`set -U fish_features`.

To preserve those flags or enable queries with `query-term`, include them in
`fish_features` in the environment that launches Bottega. A shell export applies
when you launch Bottega from that shell; it does not configure a desktop app
launched from the Dock or Finder. Enabling queries can restore the startup wait.
