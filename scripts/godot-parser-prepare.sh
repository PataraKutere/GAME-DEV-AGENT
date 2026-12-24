#!/usr/bin/env bash
# Download official matching editor once; no model source is run here.
set -euo pipefail
: "${GITHUB_ENV:?GitHub Actions environment required}"
base=https://github.com/godotengine/godot-builds/releases/download/4.8-stable
name=Godot_v4.8-stable_linux.x86_64
dir=$(mktemp -d /tmp/gda-parser.XXXXXXXX)
chmod 755 "$dir"
curl -fsSL --connect-timeout 20 --max-time 180 --retry 2 "$base/$name.zip" -o "$dir/godot.zip"
printf 'df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893  %s\n' "$dir/godot.zip" | sha256sum -c
unzip -q "$dir/godot.zip" -d "$dir"
rm "$dir/godot.zip"
chmod 555 "$dir/$name"
"$dir/$name" --version | grep -F '4.8.stable'
printf 'GDA_CREATOR_PARSE_GATE=1\nGDA_CREATOR_CHECK_ENGINE=%s\n' "$dir/$name" >> "$GITHUB_ENV"
