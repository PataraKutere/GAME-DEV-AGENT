#!/usr/bin/env bash
# Mandatory production Godot executor: no credential-bearing generated-code
# process. Downloads are trusted preparation; the build runs in an isolated
# unprivileged UID, PID/network namespace, with a clean allowlisted environment.
set -euo pipefail
umask 022
repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
original="$(realpath "$1")"
test -d "$original/src"; test -f "$original/project.godot"
: "${ANDROID_HOME:?Android SDK required}"
: "${JAVA_HOME:?Java SDK required}"
for tool in sudo unshare setpriv; do command -v "$tool" >/dev/null; done
sudo -n true
tmp="$(mktemp -d /tmp/gda-isolated.XXXXXXXX)"
cleanup(){ sudo -n chown -h -R -P "$(id -u):$(id -g)" "$tmp" >/dev/null 2>&1 || true; rm -rf -- "$tmp"; }
trap cleanup EXIT
chmod 755 "$tmp"
mkdir "$tmp/project" "$tmp/home" "$tmp/tools" "$tmp/downloads"
# No source symlink may lead outside the isolated input snapshot.
if find "$original" -type l -print -quit | grep -q .; then echo "Isolation rejected symbolic link in input"; exit 1; fi
cp -a "$original/." "$tmp/project/"
cp -a "$repo/scripts" "$repo/agent" "$repo/templates" "$tmp/tools/"
# Tool-owned executable code and downloaded archives are read-only to the
# isolated UID; only the candidate and scratch home are writable.
chmod -R go-w,a+rX "$tmp/tools"
version=4.8-stable
base="https://github.com/godotengine/godot-builds/releases/download/$version"
curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_linux.x86_64.zip" -o "$tmp/downloads/godot.zip"
curl --fail --location --connect-timeout 20 --max-time 300 --retry 2 "$base/Godot_v${version}_export_templates.tpz" -o "$tmp/downloads/templates.zip"
chmod 644 "$tmp/downloads/"*.zip
args=("$tmp/project")
if [ "$#" -ge 2 ]; then cp "$2" "$tmp/identity.json"; chmod 644 "$tmp/identity.json"; args+=("$tmp/identity.json"); fi
# Bind the test proposal to this exact pre-import candidate; missing/stale
# proposals become unavailable, not an invented success.
(cd "$repo" && python3 -m agent.gameplay_contract prepare "$original" "${3:-/dev/null}" "$tmp/gameplay-contract.json")
chmod 644 "$tmp/gameplay-contract.json"
sudo -n chown -h -R -P 65534:65534 "$tmp/project" "$tmp/home"
# Validate the actual isolation configuration; if unavailable fail closed.
# The environment is constructed rather than filtered, so unknown future
# secret variables, GITHUB_TOKEN and provider API keys cannot be inherited.
runner=(sudo -n unshare --net --pid --fork --kill-child --mount-proc --
    setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs --
    env -i "PATH=$JAVA_HOME/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" "HOME=$tmp/home"
    "ANDROID_HOME=$ANDROID_HOME" "ANDROID_SDK_ROOT=$ANDROID_HOME" "JAVA_HOME=$JAVA_HOME"
    "PYTHONPATH=$tmp/tools" "LANG=C.UTF-8" "XDG_DATA_HOME=$tmp/home/.local/share"
    "XDG_CONFIG_HOME=$tmp/home/.config" "XDG_CACHE_HOME=$tmp/home/.cache"
    "GDA_ENGINE_ARCHIVE=$tmp/downloads/godot.zip" "GDA_TEMPLATES_ARCHIVE=$tmp/downloads/templates.zip"
    "GDA_CRYSTAL_ACCEPTANCE=${GDA_CRYSTAL_ACCEPTANCE:-0}" "GDA_GAMEPLAY_CONTRACT=$tmp/gameplay-contract.json"
    "GDA_TEMPLATE_PROFILE=${GDA_TEMPLATE_PROFILE:-green2d}" "GDA_TEMPLATE_VERSION=${GDA_TEMPLATE_VERSION:-}")
"${runner[@]}" bash -c 'set -eu; test "$(id -u)" = 65534; test "$(id -g)" = 65534; command -v ip >/dev/null; route="$(ip route show default)"; route6="$(ip -6 route show default)"; test -z "$route$route6"; test "$(ip -o link show | wc -l)" -eq 1; test -z "${OPENROUTER_API_KEY:-}${GITHUB_TOKEN:-}${RUNNER_TOKEN:-}"; grep -Eq "^NoNewPrivs:[[:space:]]+1$" /proc/self/status; echo "PASS restricted UID, no default network route, no provider credentials, no new privileges"'
(
 cd "$tmp/tools"
 "${runner[@]}" timeout -k 10 900 bash "$tmp/tools/scripts/godot-ci.sh" "${args[@]}"
)
# Namespace is gone now. Never follow links that the generated process made.
sudo -n chown -h -R -P "$(id -u):$(id -g)" "$tmp/project" "$tmp/home"
if find "$tmp/project" -type l -print -quit | grep -q .; then echo "Isolation rejected symbolic link in build output"; exit 1; fi
(cd "$repo" && python3 -m agent.build_source_guard "$original" "$tmp/project")
outputs=(game-arm64-debug.apk game-arm64-debug.apk.sha256 game-arm64-debug.apk.signing.json game-runtime-probe.json game-gameplay-evidence.json green-apk-proof.json)
for name in "${outputs[@]}"; do
  test -f "$tmp/project/$name" && test ! -L "$tmp/project/$name" && test -s "$tmp/project/$name"
done
(cd "$tmp/project" && sha256sum -c game-arm64-debug.apk.sha256)
for name in "${outputs[@]}"; do install -m 0644 "$tmp/project/$name" "$original/$name"; done
echo "PASS isolated Godot build; verified artifacts copied from restricted candidate"
