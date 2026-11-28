# T3 ShowAI

The application starts from T3 Code v0.1.12
(`ca81b7b97a1c4b91e5ac25768d0f6629f37732fd`). The sidebar subtask hierarchy is adapted from
Stardust v1.2.4 (`06f1fee44e9fdc8110d49d124ed5299f153405f8\)). The bundled application uses the
upstream provider drivers and private direct pairing. Copyright notices are in LICENSE.

## Local state

The Mac app has its own bundle identifier and defaults to `~/.t3-showai`. To initialize the profile
from an existing installation, run `python3 scripts/migrate-private-profile.py`. Provide
`--showai-cli` and `--showai-node` to configure the local ShowAI library at the same time.
The migration uses SQLite online backup, copies settings, attachments and provider state, and
creates an independent profile. It also preserves the installed Antigravity and Kimi runtimes and
the Kimi registry receipts. Use `--providers-only` to fill missing provider tools in an existing
private profile. On first launch, the desktop app imports the original display preferences into
its own Chromium profile. Previously paired devices must pair again. Copied schedules are
paused so two installations do not execute them simultaneously.

In a thread, **ShowAI** opens the workbench in the right panel using the host's configured local
ShowAI CLI. Select a Page or Board to edit the original in its own tab. Selecting the same page
again focuses its tab. The ShowAI icon in the editor returns to the workbench.

Use **ShowAI pages** to send a saved page to the current chat. Select a document card to open
its page in the side panel. Each card has an **Open** dropdown with **Open in T3 side panel**
and **Open in ShowAI**. The desktop option appends the page to the ShowAI window on the host.
The same dropdown is available on saved-page cards sent by the agent.

## Builds

Use the repository's pinned Node and pnpm versions. Install the workspace dependencies with
`pnpm install --frozen-lockfile`. The local Mac bundle uses `vp run dist:desktop:dmg:arm64`.
For iOS, create the Xcode project with `pnpm --dir apps/mobile exec expo prebuild --platform ios`,
then build the T3ShowAI scheme in Xcode. Use a signing team that includes the target device for a
device build. The complete app uses the same React Native client across compact and regular
windows, including the iPhone Duo outer and inner displays.

For remote use, pair the mobile client with the Mac's private Tailscale Serve HTTPS endpoint.
T3 ShowAI blocks connections to official T3 service domains and the upstream app's release and
model catalog endpoints. Provider services can use their public endpoints for account access and
quota checks. Vendor relay, product analytics and mobile over-the-air updates are disabled.
