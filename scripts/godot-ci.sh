#!/usr/bin/env bash
set -euo pipefail
project="$(realpath "$1")"
version=4.8-stable
version_dir=4.8.stable
base="https://github.com/godotengine/godot-builds/releases/download/$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_linux.x86_64.zip" -o "$tmp/godot.zip"
unzip -q "$tmp/godot.zip" -d "$tmp"
godot="$tmp/Godot_v${version}_linux.x86_64"
timeout 180 "$godot" --headless --path "$project" --editor --import --quit 2>&1 | tee "$tmp/import.log"
if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR: Node not found' "$tmp/import.log"; then exit 1; fi
timeout 180 "$godot" --headless --path "$project" --quit-after 30 2>&1 | tee "$tmp/run.log"
if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR: Node not found' "$tmp/run.log"; then exit 1; fi
while IFS= read -r -d '' script; do
    timeout 180 "$godot" --headless --path "$project" --script "$script" --check-only 2>&1 | tee "$tmp/check.log"
    if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR: Node not found' "$tmp/check.log"; then exit 1; fi
done < <(find "$project/src" -type f -name '*.gd' -print0)
# Export debug APK using matching official templates and runner SDK.
curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_export_templates.tpz" -o "$tmp/templates.zip"
unzip -q "$tmp/templates.zip" -d "$tmp"
mkdir -p "$HOME/.local/share/godot/export_templates/$version_dir"
cp -a "$tmp/templates/." "$HOME/.local/share/godot/export_templates/$version_dir/"
: "${ANDROID_HOME:?Android SDK required}"
: "${JAVA_HOME:?Java SDK required}"
mkdir -p "$HOME/.config/godot" "$HOME/.android"
keytool -genkeypair -keystore "$HOME/.android/debug.keystore" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug' || test -f "$HOME/.android/debug.keystore"
cat > "$HOME/.config/godot/editor_settings-4.8.tres" <<SETTINGS
[gd_resource type="EditorSettings" format=3]
[resource]
export/android/android_sdk_path = "$ANDROID_HOME"
export/android/java_sdk_path = "$JAVA_HOME"
export/android/debug_keystore = "$HOME/.android/debug.keystore"
export/android/debug_keystore_user = "androiddebugkey"
export/android/debug_keystore_pass = "android"
SETTINGS
timeout 180 "$godot" --headless --path "$project" --export-debug "Android ARM64" "$project/game-arm64-debug.apk" 2>&1 | tee "$tmp/export.log"
test -s "$project/game-arm64-debug.apk"
unzip -tq "$project/game-arm64-debug.apk"
unzip -Z1 "$project/game-arm64-debug.apk" > "$tmp/apk-files.txt"
grep -q '^lib/arm64-v8a/' "$tmp/apk-files.txt"
if grep -Eq '^lib/(armeabi-v7a|x86|x86_64)/' "$tmp/apk-files.txt"; then
    echo "Unexpected non-ARM64 native libraries" >&2
    exit 1
fi
sha256sum "$project/game-arm64-debug.apk" > "$project/game-arm64-debug.apk.sha256"
