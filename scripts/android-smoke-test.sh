#!/usr/bin/env bash
# Installs a debug APK on a running emulator/device and verifies the app launches.
#
# Checks: the APK installs, the launcher activity starts, the app process is
# still alive and in the foreground after a settle period, no crash or ANR is
# logged for the package, and the Capacitor WebView renders visible content.
# A screenshot, logcat, UI dump and result.json (pass/fail, Android version,
# WebView version, launch time, failure reason) are saved to the results directory.
#
# Usage: android-smoke-test.sh <apk-file-or-dir> [results-dir]
# Env:   ADB (default adb), PACKAGE (overrides detection), API_LEVEL (label only),
#        SMOKE_SETTLE_SECONDS (default 20), SMOKE_RENDER_TIMEOUT (default 90),
#        SMOKE_BOOT_TIMEOUT (default 300).
set -uo pipefail

INPUT="${1:?usage: android-smoke-test.sh <apk-file-or-dir> [results-dir]}"
OUT="${2:-smoke-results}"
ADB="${ADB:-adb}"
SETTLE="${SMOKE_SETTLE_SECONDS:-20}"
RENDER_TIMEOUT="${SMOKE_RENDER_TIMEOUT:-90}"
BOOT_TIMEOUT="${SMOKE_BOOT_TIMEOUT:-300}"
PKG="${PACKAGE:-}"
mkdir -p "$OUT"
DEVICE_SDK=""
DEVICE_RELEASE=""
WEBVIEW_VERSION=""
LAUNCH_MS=""

log() { echo "[smoke] $*"; }

json_str() { printf '"%s"' "$(printf '%s' "$1" | tr -d '\r' | tr '\n' ' ' | sed 's/\\/\\\\/g; s/"/\\"/g')"; }

write_result() {
  {
    printf '{\n'
    printf '  "status": %s,\n' "$(json_str "$1")"
    printf '  "apiLevel": %s,\n' "$(json_str "${API_LEVEL:-$DEVICE_SDK}")"
    printf '  "deviceSdk": %s,\n' "$(json_str "$DEVICE_SDK")"
    printf '  "androidVersion": %s,\n' "$(json_str "$DEVICE_RELEASE")"
    printf '  "webViewVersion": %s,\n' "$(json_str "$WEBVIEW_VERSION")"
    printf '  "launchTimeMs": %s,\n' "$(json_str "$LAUNCH_MS")"
    printf '  "package": %s,\n' "$(json_str "$PKG")"
    printf '  "reason": %s\n' "$(json_str "${2:-}")"
    printf '}\n'
  } >"$OUT/result.json"
}

collect() {
  "$ADB" exec-out screencap -p >"$OUT/screen.png" 2>/dev/null || true
  "$ADB" logcat -d >"$OUT/logcat.txt" 2>/dev/null || true
}

fail() {
  echo "::error::Android smoke test failed${API_LEVEL:+ on API $API_LEVEL}: $1"
  write_result failed "$1"
  collect
  exit 1
}

adb_shell() { "$ADB" shell "$@" 2>/dev/null | tr -d '\r'; }

# Resolve the APK and its package name.
if [ -d "$INPUT" ]; then
  mapfile -t apks < <(find "$INPUT" -maxdepth 1 -name '*.apk' | sort)
  [ "${#apks[@]}" -eq 1 ] || fail "expected exactly one .apk in $INPUT, found ${#apks[@]}"
  APK="${apks[0]}"
else
  APK="$INPUT"
fi
[ -f "$APK" ] || fail "APK not found: $APK"

if [ -z "$PKG" ] && [ -f "$(dirname "$APK")/badging.txt" ]; then
  PKG="$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$(dirname "$APK")/badging.txt" | head -n1)"
fi
if [ -z "$PKG" ] && [ -n "${ANDROID_HOME:-}" ]; then
  aapt2="$(ls -d "$ANDROID_HOME"/build-tools/*/ 2>/dev/null | sort -V | tail -n1)aapt2"
  [ -x "$aapt2" ] && PKG="$("$aapt2" dump packagename "$APK" 2>/dev/null | tr -d '\r')"
fi
[ -n "$PKG" ] || fail "could not determine the APK package name (set PACKAGE)"
log "APK: $APK"
log "Package: $PKG"

# Wait for the device to finish booting.
"$ADB" wait-for-device || fail "no device available"
deadline=$((SECONDS + BOOT_TIMEOUT))
until [ "$(adb_shell getprop sys.boot_completed)" = "1" ]; do
  [ "$SECONDS" -lt "$deadline" ] || fail "device did not finish booting within ${BOOT_TIMEOUT}s"
  sleep 2
done
DEVICE_SDK="$(adb_shell getprop ro.build.version.sdk)"
DEVICE_RELEASE="$(adb_shell getprop ro.build.version.release)"
for provider in com.google.android.webview com.android.webview com.android.chrome; do
  WEBVIEW_VERSION="$(adb_shell dumpsys package "$provider" | sed -n 's/^ *versionName=//p' | head -n1)"
  [ -z "$WEBVIEW_VERSION" ] || { WEBVIEW_VERSION="$WEBVIEW_VERSION ($provider)"; break; }
done
log "Device booted: Android $DEVICE_RELEASE (API $DEVICE_SDK), WebView ${WEBVIEW_VERSION:-unknown}."
if [ -n "${API_LEVEL:-}" ] && [ "$DEVICE_SDK" != "$API_LEVEL" ]; then
  fail "expected an API $API_LEVEL device but the emulator reports API $DEVICE_SDK"
fi

# Install.
install_output="$("$ADB" install -r -g "$APK" 2>&1)"
echo "$install_output"
echo "$install_output" | grep -q "Success" || fail "APK installation failed"
adb_shell pm path "$PKG" | grep -q "^package:" || fail "$PKG is not installed after adb install"
log "Installed."

# Launch the launcher activity.
ACTIVITY="$(adb_shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER "$PKG" | tail -n1)"
[[ "$ACTIVITY" == "$PKG/"* ]] || fail "no launcher activity found for $PKG"
"$ADB" logcat -c 2>/dev/null || true
start_output="$(adb_shell am start -W -n "$ACTIVITY")"
echo "$start_output"
echo "$start_output" | grep -q "Status: ok" || fail "could not start $ACTIVITY"
LAUNCH_MS="$(echo "$start_output" | sed -n 's/^TotalTime: *//p' | head -n1)"
log "Launched $ACTIVITY; waiting ${SETTLE}s for the app to settle."
sleep "$SETTLE"

# Crash / ANR / liveness checks.
"$ADB" logcat -d >"$OUT/logcat.txt" 2>/dev/null || true
if grep -A4 "FATAL EXCEPTION" "$OUT/logcat.txt" | grep -q "Process: $PKG"; then
  grep -A20 "FATAL EXCEPTION" "$OUT/logcat.txt" | head -n 40
  fail "$PKG crashed after launch"
fi
grep -q "ANR in $PKG" "$OUT/logcat.txt" && fail "$PKG is not responding (ANR)"
[ -n "$(adb_shell pidof "$PKG")" ] || fail "$PKG is not running ${SETTLE}s after launch"
adb_shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp" | grep -q "$PKG" ||
  fail "$PKG is not in the foreground after launch"
log "App process is alive and in the foreground."

# The Capacitor WebView must render visible content.
deadline=$((SECONDS + RENDER_TIMEOUT))
rendered=false
while [ "$SECONDS" -lt "$deadline" ]; do
  adb_shell uiautomator dump /sdcard/smoke-ui.xml >/dev/null
  "$ADB" exec-out cat /sdcard/smoke-ui.xml >"$OUT/ui.xml" 2>/dev/null || true
  if grep -q 'class="android.webkit.WebView"' "$OUT/ui.xml" &&
    grep -oE '(text|content-desc)="[^"]+"' "$OUT/ui.xml" | grep -qvE '="(PayPulse|DRPAY)?"$'; then
    rendered=true
    break
  fi
  sleep 3
done
[ "$rendered" = true ] || fail "the app's WebView did not render visible content within ${RENDER_TIMEOUT}s"
log "WebView rendered: $(grep -oE 'text="[^"]+"' "$OUT/ui.xml" | head -n 3 | tr '\n' ' ')"

write_result passed
collect
log "Smoke test passed on Android $DEVICE_RELEASE (API $DEVICE_SDK): $PKG installed, launched and rendered."
