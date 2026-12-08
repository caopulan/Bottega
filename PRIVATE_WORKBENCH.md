# Bottega

Bottega is a personal fork starting from Bottega v0.1.12
(`ca81b7b97a1c4b91e5ac25768d0f6629f37732fd`), with sidebar subtask hierarchy adapted from
Stardust v1.2.4 (`06f1fee44e9fdc8110d49d124ed5299f153405f8`). The bundled application uses the
upstream provider drivers and private direct pairing. Copyright notices are in LICENSE.

## Local state

The Mac app has its own bundle identifier (`ai.renaissancemind.bottega.desktop`) and defaults to `~/.t3-chunqiu`.
To initialize a profile from an existing installation, run `python3 scripts/migrate-private-profile.py`.
The migration uses SQLite online backup, copies settings, attachments and provider state, and
creates an independent profile. It also preserves installed Antigravity and Kimi runtimes and
registry receipts. Use `--providers-only` to fill missing provider tools in an existing profile.
On first launch, the desktop app imports display preferences into its own Chromium profile.
Previously paired devices must pair again, and copied schedules are paused so two installations do
not execute them simultaneously.

## Builds

Use the repository's pinned Node and pnpm versions. Install workspace dependencies with
`pnpm install --frozen-lockfile`. The local Mac bundle uses `vp run dist:desktop:dmg:arm64`.
For iOS, create the Xcode project with `pnpm --dir apps/mobile exec expo prebuild --platform ios`,
then build the `Bottega` scheme in Xcode. Use a signing team that includes the target device for a
device build. The complete app uses the same React Native client across compact and regular
windows, including the iPhone Duo outer and inner displays.

For remote use, pair the mobile client with the Mac's private Tailscale Serve HTTPS endpoint.
Bottega blocks connections to official T3 service domains and the upstream app's release and
model catalog endpoints. Provider services can use their public endpoints for account access and
quota checks. Vendor relay, product analytics and mobile over-the-air updates are disabled.
