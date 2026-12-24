#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_APP=""
CACHE_DIR="${TMPDIR:-/tmp}/bottega-surface-host-build"
TARGET_ARCH="${ARCH:-$(uname -m)}"
SIGN_BUNDLE=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-app)
      OUT_APP="$2"
      shift 2
      ;;
    --cache-dir)
      CACHE_DIR="$2"
      shift 2
      ;;
    --arch)
      TARGET_ARCH="$2"
      shift 2
      ;;
    --no-sign)
      SIGN_BUNDLE=0
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

if [[ -z "$OUT_APP" ]]; then
  echo "Usage: build.sh --out-app <path/to/Bottega Surface Host.app> [--cache-dir <dir>] [--arch <arm64|x86_64>] [--no-sign]" >&2
  exit 2
fi

MBEDTLS_PREFIX="${TAILRTC_MBEDTLS_PREFIX:-$CACHE_DIR/mbedtls-min-$TARGET_ARCH}"
if [[ ! -f "$MBEDTLS_PREFIX/lib/libmbedcrypto.a" ]]; then
  for brew_candidate in "/opt/homebrew/opt/mbedtls@3" "/usr/local/opt/mbedtls@3"; do
    if [[ -f "$brew_candidate/lib/libmbedtls.a" ]] && ! command -v cmake >/dev/null 2>&1; then
      MBEDTLS_PREFIX="$brew_candidate"
      break
    fi
  done
fi

if [[ ! -f "$MBEDTLS_PREFIX/lib/libmbedcrypto.a" ]]; then
  ARCH="$TARGET_ARCH" \
  MACOSX_DEPLOYMENT_TARGET="14.0" \
  TAILRTC_DEPS_DIR="$CACHE_DIR/mbedtls-deps-$TARGET_ARCH" \
  TAILRTC_MBEDTLS_PREFIX="$MBEDTLS_PREFIX" \
  "$ROOT_DIR/tailrtc/scripts/build_mbedtls_min.sh"
fi

MBEDTLS_SSL_LIB="$MBEDTLS_PREFIX/lib/libmbedtls.a"
DTLS_CFLAGS=()
if [[ -f "$MBEDTLS_PREFIX/lib/libmbedtls_srv.a" ]]; then
  MBEDTLS_SSL_LIB="$MBEDTLS_PREFIX/lib/libmbedtls_srv.a"
  DTLS_CFLAGS+=(-DTAILRTC_DTLS_SERVER_ONLY=1)
fi

OBJ_DIR="$CACHE_DIR/obj-$TARGET_ARCH-$$"
mkdir -p "$OBJ_DIR"
trap 'rm -rf "$OBJ_DIR"' EXIT

C_SOURCES=(
  "apple_alt.c"
  "bwe.c"
  "dtls.c"
  "crypto/ecp_p256_alt.c"
  "ice_stun.c"
  "rtp_rtcp.c"
  "sctp.c"
  "sctp_data.c"
  "sdp.c"
  "sdp_answer.c"
  "slab.c"
  "srtp_wrap.c"
  "tailrtc.c"
  "tailrtc_crypto.c"
  "tailrtc_media.c"
  "tailrtc_send.c"
  "tailrtc_transport.c"
)

OBJ_FILES=()
for rel in "${C_SOURCES[@]}"; do
  obj_name="$(echo "$rel" | tr '/' '_').o"
  obj_path="$OBJ_DIR/$obj_name"
  xcrun clang \
    -arch "$TARGET_ARCH" \
    -mmacosx-version-min=14.0 \
    -std=c11 \
    -O2 \
    -Wno-shorten-64-to-32 \
    "${DTLS_CFLAGS[@]+"${DTLS_CFLAGS[@]}"}" \
    -I"$ROOT_DIR/tailrtc/include" \
    -I"$ROOT_DIR/tailrtc/src" \
    -I"$MBEDTLS_PREFIX/include" \
    -c "$ROOT_DIR/tailrtc/src/$rel" \
    -o "$obj_path"
  OBJ_FILES+=("$obj_path")
done

CTAILRTC_LIB="$OBJ_DIR/libctailrtc.a"
xcrun libtool -static -o "$CTAILRTC_LIB" "${OBJ_FILES[@]}"

CONTENTS_DIR="$OUT_APP/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
mkdir -p "$MACOS_DIR"

cat > "$CONTENTS_DIR/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>com.bottega.surface-host</string>
  <key>CFBundleName</key>
  <string>Bottega Surface Host</string>
  <key>CFBundleDisplayName</key>
  <string>Bottega Surface Host</string>
  <key>CFBundleExecutable</key>
  <string>BottegaSurfaceHost</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.1.0</string>
  <key>CFBundleVersion</key>
  <string>2</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

TMP_BIN="$MACOS_DIR/BottegaSurfaceHost.tmp.$$"
xcrun swiftc \
  -target "${TARGET_ARCH}-apple-macosx14.0" \
  -O \
  -import-objc-header "$ROOT_DIR/tailrtc/include/tailrtc.h" \
  "$ROOT_DIR/Models.swift" \
  "$ROOT_DIR/Encoder.swift" \
  "$ROOT_DIR/Catalog.swift" \
  "$ROOT_DIR/CaptureSession.swift" \
  "$ROOT_DIR/InputBridge.swift" \
  "$ROOT_DIR/WebRtcEngine.swift" \
  "$ROOT_DIR/Server.swift" \
  "$ROOT_DIR/main.swift" \
  "$CTAILRTC_LIB" \
  "$MBEDTLS_SSL_LIB" \
  "$MBEDTLS_PREFIX/lib/libmbedx509.a" \
  "$MBEDTLS_PREFIX/lib/libmbedcrypto.a" \
  -framework Security \
  -framework CoreFoundation \
  -framework AppKit \
  -framework ScreenCaptureKit \
  -framework VideoToolbox \
  -framework CoreMedia \
  -framework CoreVideo \
  -framework CoreImage \
  -framework CoreGraphics \
  -framework ApplicationServices \
  -framework ImageIO \
  -framework UniformTypeIdentifiers \
  -framework Network \
  -o "$TMP_BIN"

chmod 0755 "$TMP_BIN"
mv "$TMP_BIN" "$MACOS_DIR/BottegaSurfaceHost"

if [[ "$SIGN_BUNDLE" == "1" ]]; then
  codesign --force --sign - --identifier "com.bottega.surface-host" "$OUT_APP" >/dev/null 2>&1 || true
fi
