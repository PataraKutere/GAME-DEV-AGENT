#!/usr/bin/env bash
# Tests an existing, exact verified APK in an ephemeral Android 16 emulator.
# Never reports an unsupported ABI or package-parser-only check as a successful install.
set -euo pipefail
apk="$(realpath "$1")"
logdir="$(realpath -m "$2")"
package="${3:-org.gamedevagent.game}"
component="${4:-org.gamedevagent.game/com.godot.game.GodotAppLauncher}"
expected_version="${5:-}"
expected_label="${6:-}"
[[ "$package" =~ ^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$ ]]
[[ "$component" == "$package/"* ]]
[[ -z "$expected_version" || "$expected_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
mkdir -p "$logdir"
export ANDROID_USER_HOME="${RUNNER_TEMP:?}/gda-android-user"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
: "${ANDROID_HOME:?Android SDK required}"
sdkmanager="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
avdmanager="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
emu="$ANDROID_HOME/emulator/emulator"
adb="$ANDROID_HOME/platform-tools/adb"
test -x "$sdkmanager"
test -x "$avdmanager"
test -e /dev/kvm
sudo chmod 666 /dev/kvm
image='system-images;android-36;google_apis;x86_64'
timeout 300 "$sdkmanager" --install emulator platform-tools "$image" >"$logdir/sdkmanager.log" 2>&1
test -x "$emu"
test -x "$adb"
"$emu" -accel-check
printf 'no\n' | "$avdmanager" create avd -n gda_api36 -k "$image" --path "$ANDROID_AVD_HOME/gda_api36.avd" --force
"$emu" -list-avds | tee "$logdir/avds.txt" | grep -Fx gda_api36
test -f "$ANDROID_AVD_HOME/gda_api36.ini"
"$emu" -avd gda_api36 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -accel on >"$logdir/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
booted=false
for i in $(seq 1 150); do
  kill -0 "$pid" 2>/dev/null || { tail -35 "$logdir/emulator.log"; exit 1; }
  if [[ "$(timeout 5 "$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then booted=true; break; fi
  sleep 2
done
test "$booted" = true
sdk="$("$adb" shell getprop ro.build.version.sdk | tr -d '\r')"
abis="$("$adb" shell getprop ro.product.cpu.abilist | tr -d '\r')"
printf 'Android API: %s; reported ABIs: %s\n' "$sdk" "$abis" | tee "$logdir/device.txt"
test "$sdk" = 36
"$adb" logcat -c
if [ -n "${GDA_LEGACY_APK:-}" ]; then
  "$adb" install -t "$GDA_LEGACY_APK" | tee "$logdir/legacy-install.txt" | grep -qx Success
  "$adb" shell pm path com.patarakutere.gamedevagent | tee "$logdir/legacy-before.txt" | grep -q '^package:'
fi
set +e
"$adb" install -t "$apk" 2>&1 | tee "$logdir/install.txt"
status=${PIPESTATUS[0]}
set -e
if [ "$status" -ne 0 ]; then
  "$adb" logcat -d -s PackageManager PackageInstaller AndroidRuntime >"$logdir/install-logcat.txt" || true
  if grep -q 'INSTALL_FAILED_NO_MATCHING_ABIS' "$logdir/install.txt"; then
    echo "ARM64 APK not supported by this emulator; installation is NOT verified."
  fi
  exit 1
fi
grep -qx 'Success' "$logdir/install.txt" || { echo "No verified install success"; exit 1; }
"$adb" shell pm path "$package" | tee "$logdir/package.txt" | grep -q '^package:'
if [ -n "${GDA_LEGACY_APK:-}" ]; then
  "$adb" shell pm path com.patarakutere.gamedevagent | tee "$logdir/legacy-after.txt" | grep -q '^package:'
  cmp "$logdir/legacy-before.txt" "$logdir/legacy-after.txt"
  echo 'PASS old package remains installed alongside the new package'
fi
if [ "${GDA_CHECK_REINSTALL:-0}" = 1 ]; then
  "$adb" install -r -t "$apk" | tee "$logdir/reinstall.txt" | grep -qx Success
  echo 'PASS reinstall with identical package and certificate'
fi
"$adb" shell am start -W -n "$component" | tee "$logdir/launch.txt"
sleep 8
"$adb" shell pidof "$package" | tee "$logdir/process.txt" | grep -Eq '[0-9]+'
"$adb" logcat -d -s AndroidRuntime >"$logdir/runtime-logcat.txt" || true
if grep -Fq "Process: $package," "$logdir/runtime-logcat.txt"; then echo "Game runtime crash"; exit 1; fi
"$adb" exec-out screencap -p > "$logdir/launch.png"
if [ -n "$expected_version" ]; then
  "$adb" shell dumpsys package "$package" > "$logdir/package-metadata.txt"
  grep -F "versionName=$expected_version" "$logdir/package-metadata.txt"
  # Agent version header and signed-out entry are actual native UI evidence;
  # never enter a real panel access key or touch user jobs in smoke testing.
  "$adb" shell uiautomator dump /sdcard/gda-smoke.xml
  "$adb" pull /sdcard/gda-smoke.xml "$logdir/ui.xml" >/dev/null
  grep -F "APK $expected_version" "$logdir/ui.xml" >/dev/null
  grep -F "Güvenli giriş" "$logdir/ui.xml" >/dev/null
  if [[ -n "$expected_label" ]]; then grep -F "$expected_label" "$logdir/ui.xml" >/dev/null; fi
  echo "PASS native APK version header and signed-out UI verified on API 36 emulator."
fi
echo "PASS exact existing APK was installed and launched on Android API 36 emulator (not a physical phone)."
