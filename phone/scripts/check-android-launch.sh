#!/usr/bin/env bash
set -euo pipefail

apk=${1:?Pass the APK to install and launch}
package=com.ironstacksoftware.noteriv
snapshot=/data/local/tmp/noteriv-startup.xml
diagnostics=${RUNNER_TEMP:-${TMPDIR:-/tmp}}/noteriv-android-launch
mkdir -p "$diagnostics"

finish() {
  local result=$?
  if [[ "$result" != 0 ]]; then
    adb exec-out screencap -p > "$diagnostics/screen.png" || true
    adb shell dumpsys activity activities > "$diagnostics/activities.txt" || true
    adb logcat -d -v threadtime > "$diagnostics/logcat.txt" || true
    grep -E 'FATAL EXCEPTION|ReactNativeJS|Fatal signal' "$diagnostics/logcat.txt" || true
    if [[ -s "$diagnostics/uiautomator.txt" ]]; then
      tail -n 12 "$diagnostics/uiautomator.txt"
    fi
  fi
}
trap finish EXIT

adb install -r "$apk"
# Onboarding is the startup assertion. Clear app state on this test emulator
# so that the result cannot depend on a restored backup or an earlier run.
adb shell pm clear "$package"
adb logcat -c
adb shell am start -W -n "$package/.MainActivity"

deadline=$((SECONDS + 90))
while (( SECONDS < deadline )); do
  if pid=$(adb shell pidof "$package") && [[ -n "$pid" ]] &&
     timeout 12s adb shell "rm -f '$snapshot' && uiautomator dump '$snapshot'" >> "$diagnostics/uiautomator.txt" 2>&1 &&
     adb exec-out cat "$snapshot" > "$diagnostics/window.xml" &&
     grep -Eq 'resource-id="([^"]*:id/)?noteriv-setup-welcome"' "$diagnostics/window.xml"; then
    sleep 5
    if [[ "$(adb shell pidof "$package")" == "$pid" ]]; then
      echo "The release APK reached Noteriv's welcome screen and stayed running."
      exit 0
    fi
    break
  fi
  sleep 2
done

echo "::error::Noteriv did not reach its welcome screen."
exit 1
