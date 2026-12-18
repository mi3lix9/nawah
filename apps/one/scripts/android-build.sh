#!/usr/bin/env bash
# Usage: scripts/android-build.sh
# Builds the Android app when sources changed since the last build (~70 s) and installs it on emulator-5554.
# Serialised by a lock. Open screens and take screenshots with T3's device tools (device_open → agent-device
# open app.nawah.one "nawah:///<path>"), not adb.
# Only emulator-5554: never the 10.53.53.53:* devices (the owner's real phones).
set -euo pipefail

export PATH=$HOME/.local/bin:$PATH ANDROID_HOME=$HOME/android-sdk ANDROID_SDK_ROOT=$HOME/android-sdk
# A development build: demo data on offer (production builds leave it out and set ONE_PUBLIC_NAWAH_URL).
export ONE_PUBLIC_NAWAH_FAKE=${ONE_PUBLIC_NAWAH_FAKE:-1}
app=$(cd "$(dirname "$0")/.." && pwd)
build=$HOME/work/nawah-one/android-build
serial=emulator-5554
stamp=$build/.built

exec 9>/tmp/nawah-android.lock
flock 9

# Rebuild when any source the app bundles is newer than the last build.
if [ ! -f "$stamp" ] || [ -n "$(find "$app/routes" "$app/src" "$app/one.config.ts" "$app/package.json" \
  "$app/../../packages" -path '*/node_modules' -prune -o -newer "$stamp" -type f -print -quit)" ]; then
  (cd "$app" && one build --target android-x86_64 --outdir "$build")
  touch "$stamp"
  apk=$(find "$build" -name '*.apk' -newer "$app/one.config.ts" -print | head -1)
  [ -n "$apk" ] || apk=$(find "$build" -name '*.apk' -print | head -1)
  adb -s "$serial" install -r "$apk"
fi

