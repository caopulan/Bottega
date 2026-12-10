#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
sdk=$(xcrun --sdk macosx --show-sdk-path)
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
xcrun swiftc -target "$(uname -m)-apple-ios18.0-macabi" -sdk "$sdk" \
  -F "$sdk/System/iOSSupport/System/Library/Frameworks" \
  "$here/../NotificationService.swift" "$here/../../../modules/bottega-private-push/ios/BotNotificationAvatar.swift" \
  "$here/main.swift" -o "$out/notification-tests"
"$out/notification-tests"
