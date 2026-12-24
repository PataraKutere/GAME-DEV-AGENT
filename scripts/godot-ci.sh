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
# Validate Android package with SDK tools, not merely ZIP integrity.
build_tools=""
while IFS= read -r candidate; do
    if [[ -x "$candidate/apksigner" && -x "$candidate/zipalign" && -x "$candidate/aapt" ]]; then
        build_tools="$candidate"
        break
    fi
done < <(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -Vr)
: "${build_tools:?Android SDK build-tools missing}"
apk="$project/game-arm64-debug.apk"
# Align before signing; re-sign with the runner debug key.
"$build_tools/zipalign" -P 16 -f 4 "$apk" "$tmp/aligned.apk"
"$build_tools/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --v2-signing-enabled true --v3-signing-enabled true --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs --min-sdk-version 24 "$tmp/signed.apk"
"$build_tools/zipalign" -c -P 16 4 "$tmp/signed.apk"
"$build_tools/aapt" dump badging "$tmp/signed.apk" | tee "$tmp/badging.txt"
grep -Eq "^package: name='[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+'" "$tmp/badging.txt"
grep -q "^launchable-activity:" "$tmp/badging.txt"
"$build_tools/aapt" dump xmltree "$tmp/signed.apk" AndroidManifest.xml > "$tmp/manifest.txt"
grep -q 'E: manifest' "$tmp/manifest.txt"
grep -q 'E: application' "$tmp/manifest.txt"
mv "$tmp/signed.apk" "$apk"
sha256sum "$project/game-arm64-debug.apk" > "$project/game-arm64-debug.apk.sha256"
