#!/usr/bin/env bash
set -euo pipefail
project="$(realpath "$1")"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
version=4.8-stable
version_dir=4.8.stable
base="https://github.com/godotengine/godot-builds/releases/download/$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [ -n "${GDA_ENGINE_ARCHIVE:-}" ]; then
    test -s "$GDA_ENGINE_ARCHIVE"
    cp "$GDA_ENGINE_ARCHIVE" "$tmp/godot.zip"
else
    curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_linux.x86_64.zip" -o "$tmp/godot.zip"
fi
unzip -q "$tmp/godot.zip" -d "$tmp"
godot="$tmp/Godot_v${version}_linux.x86_64"
profile="$(python3 -m agent.creator3d expect "$project")"
if [[ "$profile" == creator3d ]]; then
    python3 -m agent.creator3d validate "$project"
fi
timeout 180 "$godot" --headless --path "$project" --editor --import --quit 2>&1 | tee "$tmp/import.log"
if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/import.log"; then exit 1; fi
timeout 180 "$godot" --headless --path "$project" --quit-after 30 2>&1 | tee "$tmp/run.log"
if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/run.log"; then exit 1; fi
while IFS= read -r -d '' script; do
    timeout 180 "$godot" --headless --path "$project" --script "$script" --check-only --quit 2>&1 | tee "$tmp/check.log"
    if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/check.log"; then exit 1; fi
done < <(find "$project/src" -type f -name '*.gd' -print0)
# Independent tool-owned launch observation. No model-provided assertions and
# no claim that all requested gameplay or phone performance has been verified.
timeout 60 "$godot" --headless --path "$project" --script "$script_dir/runtime-probe.gd" 2>&1 | tee "$tmp/runtime-probe.log"
python3 -m agent.runtime_evidence "$tmp/runtime-probe.log" "$project/game-runtime-probe.json"
# The trusted outer wrapper supplies the source-bound validated JSON.
if [ -n "${GDA_GAMEPLAY_CONTRACT:-}" ]; then
    if python3 -c 'import json,sys; sys.exit(not bool(json.load(open(sys.argv[1]))["cases"]))' "$GDA_GAMEPLAY_CONTRACT"; then
        if ! timeout 45 "$godot" --headless --fixed-fps 60 --path "$project" --script "$script_dir/gameplay-probe.gd" -- "$GDA_GAMEPLAY_CONTRACT" 2>&1 | tee "$tmp/gameplay.log"; then
            printf "\nERROR: gameplay probe did not exit successfully\n" >> "$tmp/gameplay.log"
            echo "Gameplay probe incomplete; no pass asserted."
        fi
        python3 -m agent.gameplay_contract result "$project" "$GDA_GAMEPLAY_CONTRACT" "$project/game-gameplay-evidence.json" --log "$tmp/gameplay.log"
    else
        python3 -m agent.gameplay_contract result "$project" "$GDA_GAMEPLAY_CONTRACT" "$project/game-gameplay-evidence.json"
    fi
fi
if [[ "${GDA_CRYSTAL_ACCEPTANCE:-0}" == 1 ]]; then
    timeout 60 "$godot" --headless --path "$project" --script "$script_dir/crystal-run-acceptance.gd" 2>&1 | tee "$tmp/crystal.log"
    grep -q '^PASS Crystal Run:' "$tmp/crystal.log"
    if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/crystal.log"; then exit 1; fi
fi
if [[ "$profile" == creator3d ]]; then
    timeout 60 "$godot" --headless --fixed-fps 60 --path "$project" --script "$script_dir/creator3d-smoke.gd" 2>&1 | tee "$tmp/creator3d.log"
    python3 -m agent.creator3d observe "$project" "$tmp/creator3d.log" "$project/game-runtime-probe.json"
elif [[ -f "$project/demirgame-profile.json" ]]; then
    [[ "$profile" == green2d || "$profile" == 3d_starter ]]
    if [[ "$profile" == '3d_starter' ]]; then
        timeout 60 "$godot" --headless --fixed-fps 60 --path "$project" --script "$script_dir/green3d-smoke.gd" 2>&1 | tee "$tmp/green3d.log"
        grep -q '^PASS GREEN3D scene camera movement interaction HUD and no crash$' "$tmp/green3d.log"
        if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/green3d.log"; then exit 1; fi
    else
        timeout 60 "$godot" --headless --fixed-fps 60 --path "$project" --script "$script_dir/green2d-smoke.gd" 2>&1 | tee "$tmp/green2d.log"
        grep -q '^PASS GREEN2D mechanics and no crash$' "$tmp/green2d.log"
        if grep -Ei 'SCRIPT ERROR|Parse Error|^ERROR:' "$tmp/green2d.log"; then exit 1; fi
    fi
fi
# Export debug APK using matching official templates and runner SDK.
if [ -n "${GDA_TEMPLATES_ARCHIVE:-}" ]; then
    test -s "$GDA_TEMPLATES_ARCHIVE"
    cp "$GDA_TEMPLATES_ARCHIVE" "$tmp/templates.zip"
else
    curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_export_templates.tpz" -o "$tmp/templates.zip"
fi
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
rm -f "$project/game-arm64-debug.apk" "$project/game-arm64-debug.apk.idsig" "$project/game-arm64-debug.apk.sha256" "$project/game-arm64-debug.apk.signing.json"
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
    if [[ -x "$candidate/apksigner" && -x "$candidate/zipalign" && -x "$candidate/aapt2" ]]; then
        build_tools="$candidate"
        break
    fi
done < <(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -Vr)
: "${build_tools:?Android SDK build-tools missing}"
apk="$project/game-arm64-debug.apk"
source_apk_sha256="$(sha256sum "$apk" | cut -d' ' -f1)"
if [ "$#" -ge 2 ]; then cp "$2" "$tmp/identity.json"; else python3 "$script_dir/apk-identity.py" prepare "$project/export_presets.cfg" preserve 0 > "$tmp/identity.json"; fi
# Repair known malformed Godot 4.8 non-Gradle manifests before alignment and signing.
python3 "$script_dir/apk-manifest-repair.py" "$apk" "$tmp/repaired.apk"
"$build_tools/zipalign" -P 16 -f 4 "$tmp/repaired.apk" "$tmp/aligned.apk"
"$build_tools/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --v2-signing-enabled true --v3-signing-enabled true --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs --min-sdk-version 24 "$tmp/signed.apk" | tee "$tmp/signing.txt"
grep -q "Verified using v2 scheme.*: true" "$tmp/signing.txt"
grep -q "Verified using v3 scheme.*: true" "$tmp/signing.txt"
"$build_tools/zipalign" -c -P 16 4 "$tmp/signed.apk"
python3 "$script_dir/apk-native-check.py" "$tmp/signed.apk"
"$build_tools/aapt2" dump badging "$tmp/signed.apk" | tee "$tmp/badging.txt"
python3 "$script_dir/apk-identity.py" verify "$tmp/badging.txt" "$tmp/identity.json"
if [[ -x "$build_tools/aapt" ]]; then "$build_tools/aapt" dump badging "$tmp/signed.apk" > "$tmp/badging-legacy.txt"; fi
grep -Eq "^package: name='[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+'" "$tmp/badging.txt"
# aapt2 does not report Godot's activity-alias as launchable-activity.
# Independently validate the actual MAIN/LAUNCHER intent and exported component.
"$build_tools/aapt2" dump xmltree --file AndroidManifest.xml "$tmp/signed.apk" > "$tmp/manifest.txt"
python3 - "$tmp/manifest.txt" <<'PYMANIFEST'
import re
import sys

stack = []
root = None
with open(sys.argv[1], encoding="utf-8") as stream:
    for line in stream:
        element = re.match(r"^(\s*)E: ([^ ]+) ", line)
        if element:
            depth = len(element.group(1))
            while stack and stack[-1][0] >= depth:
                stack.pop()
            node = {"tag": element.group(2), "attrs": {}, "children": []}
            if stack:
                stack[-1][1]["children"].append(node)
            elif root is None:
                root = node
            stack.append((depth, node))
            continue
        attr = re.match(r'^\s*A: (?:http://schemas.android.com/apk/res/android:)?([^()=]+)(?:\(0x[0-9a-fA-F]+\))?=(.*)$', line)
        if attr and stack:
            key, raw = attr.groups()
            stack[-1][1]["attrs"][key] = raw.split(' (Raw: ', 1)[0].strip('"')

def check(condition, description):
    if not condition:
        raise SystemExit("APK manifest validation failed: " + description)

def children(node, tag):
    return [child for child in node["children"] if child["tag"] == tag]

check(root and root["tag"] == "manifest", "manifest")
package = root["attrs"].get("package", "")
check(re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+", package), "package name")
apps = children(root, "application")
check(len(apps) == 1, "single application")
app = apps[0]
check(app["attrs"].get("enabled", "true") == "true", "application enabled")
providers = [authority for provider in children(app, "provider") for authority in provider["attrs"].get("authorities", "").split(";")]
check(all(providers) and len(providers) == len(set(providers)) or not providers, "unique nonempty provider authorities")
for feature in children(root, "uses-feature"):
    attrs = feature["attrs"]
    if attrs.get("name") in ("android.hardware.vulkan.level", "android.hardware.vulkan.version"):
        check(attrs.get("required", "true") in ("true", "false", "0xffffffff", "0x0"), "Vulkan boolean required")
        check(re.fullmatch(r"(?:0x[0-9a-fA-F]+|[0-9]+)", attrs.get("version", "0")), "Vulkan numeric version")


def full_name(name):
    if not name:
        return ""
    if name.startswith("."):
        return package + name
    return package + "." + name if "." not in name else name

activities = {full_name(item["attrs"].get("name", "")): item for item in children(app, "activity")}
def launchable(item):
    attrs = item["attrs"]
    if attrs.get("exported") not in ("true", "0xffffffff") or attrs.get("enabled", "true") != "true":
        return False
    if not full_name(attrs.get("name", "")):
        return False
    if item["tag"] == "activity-alias":
        target = activities.get(full_name(attrs.get("targetActivity", "")))
        if not target or target["attrs"].get("enabled", "true") != "true":
            return False
    for intent in children(item, "intent-filter"):
        actions = {a["attrs"].get("name") for a in children(intent, "action")}
        categories = {c["attrs"].get("name") for c in children(intent, "category")}
        if "android.intent.action.MAIN" in actions and "android.intent.category.LAUNCHER" in categories:
            return True
    return False

check(any(launchable(item) for item in children(app, "activity") + children(app, "activity-alias")), "exported, enabled MAIN/LAUNCHER activity or alias with valid target")
print("APK manifest package and launcher verified")
PYMANIFEST
cert="$(python3 "$script_dir/apk-signing-cert.py" "$tmp/signing.txt")"
mv "$tmp/signed.apk" "$apk"
# The model-selected level must actually ship, not only exist in source.
if [[ "$profile" == green2d || "$profile" == 3d_starter ]]; then
    unzip -p "$apk" assets/src/level.json > "$tmp/exported-level.json"
    cmp "$project/src/level.json" "$tmp/exported-level.json"
    echo "PASS locked level parameters included byte-for-byte in signed Android APK"
fi
(cd "$project" && sha256sum game-arm64-debug.apk > game-arm64-debug.apk.sha256)
# A fresh Actions debug key cannot be assumed update-compatible with previous APKs.
python3 - "$cert" "$apk.signing.json" "$apk.sha256" "$tmp/identity.json" "$source_apk_sha256" <<'PYSIGN'
import json, sys
cert = sys.argv[1]
with open(sys.argv[2], "w", encoding="utf-8") as out:
    json.dump({"signing": "debug-test", "identity": json.load(open(sys.argv[4], encoding="utf-8")), "pre_resign_apk_sha256": sys.argv[5], "certificate_sha256": cert, "apk_sha256": open(sys.argv[3], encoding="utf-8").read().split()[0], "update_compatibility": "requires matching previous certificate", "device_install_verified": False}, out, indent=2)
    out.write("\n")
PYSIGN

# Trusted proof is written only after real syntax, smoke, ARM64 export,
# zipalign, signer verification and actual local SHA checks have passed.
python3 - "$apk" "$project/green-apk-proof.json" "$profile" <<'PYGREEN'
import hashlib,json,sys
from pathlib import Path
apk=Path(sys.argv[1]);actual=hashlib.sha256(apk.read_bytes()).hexdigest()
assert actual==Path(str(apk)+".sha256").read_text().split()[0]
proof={"schema":1,"apk_sha256":actual,"apk_bytes":apk.stat().st_size,"syntax":True,"smoke":True,"arm64_sign":True}
if sys.argv[3]=="3d_starter":
    manifest=json.loads((apk.parent/"demirgame-profile.json").read_text())["locked_files"]
    proof.update(schema=2,profile="3d_starter",scene_3d=True,template_version=hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(",",":")).encode()).hexdigest())
elif sys.argv[3]=="creator3d":
    from agent.creator3d import VERSION,verify_observation
    verify_observation(apk.parent)
    proof.update(schema=3,profile="creator3d",scene_3d=True,template_version=VERSION,source_changed=True,input_observed=True)
Path(sys.argv[2]).write_text(json.dumps(proof,sort_keys=True))
print("PASS green APK local SHA-256 and build checks; D1 confirmation pending")
PYGREEN
