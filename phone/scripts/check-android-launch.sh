#!/usr/bin/env bash
set -euo pipefail

apk=${1:?Pass the APK to install and launch}
package=com.ironstacksoftware.noteriv
snapshot=/data/local/tmp/noteriv-startup.xml
output=$(mktemp)

finish() {
  local result=$?
  if [[ "$result" != 0 ]]; then
    adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative libc
  fi
  rm -f "$output"
}
trap finish EXIT

adb install -r "$apk"
adb logcat -c
adb shell am start -W -n "$package/.MainActivity"
for _ in {1..12}; do
  if pid=$(adb shell pidof "$package") &&
     [[ -n "$pid" ]] &&
     adb shell uiautomator dump "$snapshot" >/dev/null 2>&1 &&
     adb exec-out cat "$snapshot" > "$output" &&
     grep -q 'text="Welcome to Noteriv"' "$output"; then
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
