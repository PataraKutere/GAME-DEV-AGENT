#!/usr/bin/env bash
# Build the stable package locally. Never create or replace the private signing key here.
set -euo pipefail
set +x
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
keydir="${1:?private key directory required}"
out="${2:?output directory required}"
bt="${3:?SDK build tools directory required}"
jar="${4:?Android platform android.jar required}"
test -s "$keydir/release.p12"; test -s "$keydir/password"
mkdir -p "$out"; out="$(realpath "$out")"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$tmp/dex" "$tmp/tests"
cd "$root"
javac -d "$tmp/tests" android-agent/src/com/patarakutere/gamedevagent/NativePolicy.java android-agent/src/com/patarakutere/gamedevagent/PrivateArtifactZip.java android-agent/tests/NativePolicyTest.java android-agent/tests/PrivateArtifactZipTest.java
java -cp "$tmp/tests" com.patarakutere.gamedevagent.NativePolicyTest
java -cp "$tmp/tests" com.patarakutere.gamedevagent.PrivateArtifactZipTest
javac -source 8 -target 8 -classpath "$jar" -d "$tmp/classes" $(find android-agent/src -name '*.java')
"$bt/d8" --min-api 23 --lib "$jar" --output "$tmp/dex" $(find "$tmp/classes" -name '*.class')
"$bt/aapt2" compile --dir android-agent/res -o "$tmp/resources.zip"
"$bt/aapt2" link -I "$jar" --manifest android-agent/AndroidManifest.xml -o "$tmp/unsigned.apk" "$tmp/resources.zip"
(cd "$tmp/dex" && zip -q "$tmp/unsigned.apk" classes.dex)
"$bt/zipalign" -P 16 -f 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
AGENT_KEYSTORE_B64="$(base64 -w0 "$keydir/release.p12")" AGENT_KEYSTORE_PASSWORD="$(cat "$keydir/password")" AGENT_KEY_ALIAS=agent bash android-agent/sign-wrapper.sh production "$tmp/aligned.apk" "$out" "$bt"
