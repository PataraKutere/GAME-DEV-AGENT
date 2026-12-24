#!/usr/bin/env bash
# Fast Godot compiler validation of a throwaway model patch. No network,
# runner credentials, signing material or writes to the original game tree.
set -eEuo pipefail
trap 'rc=$?; echo "ERROR: isolated verification runner exited $rc at setup/script line $LINENO" >&2' ERR
umask 022
root="$(realpath "$1")"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
engine="$(realpath "$2")"
[[ "$engine" == /tmp/gda-parser.*/Godot_v4.8-stable_linux.x86_64 ]]
test -x "$engine"; test -f "$root/project.godot"; test -d "$root/src"
for bin in sudo unshare setpriv timeout; do command -v "$bin" >/dev/null; done
sudo -n true
if find "$root/src" -type l -print -quit | grep -q .; then echo "SCOPE_BLOCKED: parser source link"; exit 2; fi
tmp=$(mktemp -d /tmp/gda-fastcheck.XXXXXXXX)
cleanup(){ sudo -n chown -h -R -P "$(id -u):$(id -g)" "$tmp" >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
chmod 755 "$tmp"; mkdir "$tmp/project" "$tmp/home"
# Trusted probe is read-only and lives outside the generated source tree.
install -m 0444 "$script_dir/creator3d-smoke.gd" "$tmp/creator3d-smoke.gd"
cp -a "$root/project.godot" "$root/main.tscn" "$root/export_presets.cfg" "$root/demirgame-profile.json" "$root/src" "$tmp/project/"
sudo -n chown -h -R -P 65534:65534 "$tmp/project" "$tmp/home"
restricted=(sudo -n unshare --net --pid --fork --kill-child --mount-proc -- setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$tmp/home" XDG_DATA_HOME="$tmp/home/data" XDG_CONFIG_HOME="$tmp/home/config" XDG_CACHE_HOME="$tmp/home/cache" LANG=C.UTF-8)
"${restricted[@]}" bash -c 'set -eu; test "$(id -u)" = 65534; test -z "$(ip route show default)$(ip -6 route show default)"; test "$(ip -o link show | wc -l)" = 1; test -z "${OPENROUTER_API_KEY:-}${GITHUB_TOKEN:-}${RUNNER_TOKEN:-}"; grep -Eq "^NoNewPrivs:[[:space:]]+1$" /proc/self/status; echo "PASS isolated compiler context"'
# Import scans global script classes; editor tool scripts are prohibited by
# creator scope validation. Every changed candidate is compiled in isolation.
"${restricted[@]}" timeout -k 5 100 bash -s -- "$engine" "$tmp/project" "$tmp/creator3d-smoke.gd" <<'GDA_GATE'
set -euo pipefail
godot=$1; project=$2
cd "$project"
"$godot" --headless --path "$project" --editor --import --quit </dev/null 2>&1 | tee "$HOME/import.log"
if grep -Ei "SCRIPT ERROR|Parse Error|^ERROR:" "$HOME/import.log"; then exit 1; fi
while IFS= read -r -d "" script; do
 "$godot" --headless --path "$project" --script "$script" --check-only --quit </dev/null 2>&1 | tee "$HOME/check.log"
 if grep -Ei "SCRIPT ERROR|Parse Error|^ERROR:" "$HOME/check.log"; then exit 1; fi
done < <(find "$project/src" -type f -name "*.gd" -print0)
echo "PASS isolated Godot compiler per-patch check"
echo "GDA_TRUSTED_STAGE=smoke"
"$godot" --headless --fixed-fps 60 --path "$project" --script "$3" </dev/null 2>&1 | tee "$HOME/scene.log"
if grep -Ei "SCRIPT ERROR|Parse Error|^ERROR:" "$HOME/scene.log"; then exit 1; fi
if [ "$(grep -c '^GDA_CREATOR3D_PROBE ' "$HOME/scene.log" || true)" != 1 ] || [ "$(grep -c '^GDA_CREATOR3D_CAMERA ' "$HOME/scene.log" || true)" != 1 ]; then
 echo "ERROR: Creator3D scene did not return independent movement and camera evidence"; exit 1
fi
echo "PASS isolated Godot runtime per-patch check"
GDA_GATE
