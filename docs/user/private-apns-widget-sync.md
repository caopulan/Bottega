# Private APNs Push & Widget Sync

Bottega can send Apple Push Notification service (APNs) triggers directly from your Mac's background Bottega Server to your paired iPhone—without Bottega Connect or any third-party push relay.

## How it works

1. **Direct APNs from your Mac Server**: Your Mac stores your Apple Developer APNs Auth Key (`.p8`) locally in its secret store (`0600` file permissions, never sent to mobile clients or committed to git) and signs ES256 JWTs to communicate directly with Apple APNs over HTTP/2.
2. **WidgetKit remote refresh (`WorkspaceStatus` & `SubscriptionUsage`)**:
   - On **iOS 26+**, the widget extension registers via `WidgetPushHandler` and receives a widget push token (`apns-push-type: widgets`, topic `<bundleId>.push-type.widgets`).
   - Your Mac sends trigger-only `{ "aps": { "content-changed": true } }` pushes when workspace session counts or subscription quotas meaningfully change (deduplicated and rate-limited).
   - When WidgetKit runs the widget's native `TimelineProvider`, the widget extension pulls a minimal read-only JSON snapshot (`GET /api/private-push/widget-snapshot`) directly from your paired Mac over LAN or Tailscale using a dedicated device-scoped Keychain token (`kSecAttrAccessibleAfterFirstUnlock`).
   - If the Mac is unreachable or the token is revoked, the widget preserves its last observed numbers but explicitly marks them **Disconnected** / **Out of date**—cached data is never presented as live.
   - Foreground updates and timed system timeline refreshes remain active as a compatible fallback on iOS 18–25 and whenever APNs is not configured.
3. **ActivityKit Live Activities** update a workspace activity already open on the phone. Session changes do not start an activity or send a banner.
4. **Bot messages** appear as ordinary iOS notifications. Each Bot’s main conversation has its own notification group. The title identifies the sender, the body previews the reply, and tapping opens the conversation in its environment. The Mac includes the current Bot photo or emoji when available. The iPhone respects iOS preview settings.

## Setup

### 1. Create an Apple Developer APNs Key

1. Sign in to the Apple Developer portal with a **paid** Apple Developer account (Personal Teams cannot sign App Groups, Push Notifications, or WidgetKit extensions).
2. Enable **Push Notifications** and **App Groups** (`group.<bundleId>`) on your iOS App ID. Enable the same App Group on the widget and Bot notification extensions. Use the bundle ID of the app installed on your phone.
3. Under **Certificates, Identifiers & Profiles → Keys**, create an **Apple Push Notifications service (APNs)** key and download the `.p8` file. Note your **Team ID** (10 characters) and **Key ID** (10 characters).

### 2. Configure Desktop Server Settings

1. Open **Settings → General → Private iOS push & widget sync** on your Mac.
2. Enter your **Team ID**, **Key ID**, **iOS Bundle ID** shown for your registered phone, and choose **Production** (TestFlight / Ad Hoc / App Store) or **Sandbox** (builds signed by Apple Development, including Release builds installed from Xcode).
3. Load or paste your `.p8` private key and click **Save credentials**, then enable **Private iOS push & widget sync**.

### 3. Pair & Enable on iPhone

1. Build and install the paid-team iOS build (`BOTTEGA_IOS_PERSONAL_TEAM=0`, `BOTTEGA_APPLE_TEAM_ID=<TeamID>`).
2. Connect your iPhone to your Mac server over LAN or Tailscale. The app automatically registers its push tokens and receives a minimal read-only widget snapshot credential stored in the shared iOS Keychain.
3. Open **Settings → Notifications** on iPhone to toggle **Bot messages** and allow notifications when iOS asks. Check **Paired Mac APNs sender** and confirm that the alert channel is ready. The Mac’s **Send test push** button sends a diagnostic notification.

## Known iOS System Limits & Behavior

- **No guaranteed immediate delivery**: Apple APNs and iOS control when background pushes wake extensions or deliver alerts. Low Power Mode, Focus modes, poor connectivity, or thermal/battery throttling can delay or coalesce deliveries.
- **WidgetKit daily reload budget**: iOS grants widgets roughly **40–70 timeline reloads per 24 hours**. T3 deduplicates state changes and enforces a minimum 60-second cooldown between widget pushes per device, with a 15-minute minimum scheduled fallback interval.
- **iOS version requirements**: `WidgetPushHandler` remote widget pushes require **iOS 26+**. On iOS 18–25, widgets continue to update via foreground publishing and system-scheduled native `TimelineProvider` refreshes over LAN/Tailscale.
- **Live Activity duration & dismissal**: ActivityKit allows a Live Activity to remain active for up to **8 hours** (and frozen on the Lock Screen for up to 4 additional hours). The private sender updates activities started on the phone.
- **Force-quit & Lock Screen behavior**:
  - After the device has been unlocked once since boot (`kSecAttrAccessibleAfterFirstUnlock`), WidgetKit can read the shared Keychain credential and refresh over LAN/Tailscale while locked.
  - Force-quitting the main app does not block ActivityKit remote pushes or WidgetKit extension refreshes, though iOS may defer or drop low-priority pushes after a force-quit until the user interacts with the app or widget again.
  - Your Mac must remain awake (or reachable via Tailscale/LAN) with Bottega Server running for widget snapshot pulls and APNs sends to succeed.
