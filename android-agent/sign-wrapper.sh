#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
mode="${1:?mode required}"
input="${2:?aligned input required}"
out="${3:?output directory required}"
bt="${4:?build-tools path required}"
case "$mode" in
 production)
  : "${AGENT_KEYSTORE_B64:?Production key missing}"
  : "${AGENT_KEYSTORE_PASSWORD:?Production password missing}"
  expected="$(tr -d '\r\n' < "$(dirname "$0")/release-cert.sha256")"
  if [[ -n "${AGENT_CERT_SHA256:-}" && "${AGENT_CERT_SHA256,,}" != "$expected" ]]; then echo "Configured fingerprint differs from pinned release signer"; exit 1; fi
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid pinned certificate SHA256"; exit 1; }
  filename=DemirGame-release.apk
  kind=configured-stable-key
  expected_package=com.patarakutere.demirgame;;
 test)
  filename=DemirGame-test.apk
  kind=debug-test
  expected_package=com.patarakutere.demirgame.test;;
 *) echo "Unknown signing mode"; exit 1;;
esac
test -s "$input"
"$bt/zipalign" -c -P 16 4 "$input"
mkdir -p "$out"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
if [[ "$mode" == production ]]; then
 printf '%s' "$AGENT_KEYSTORE_B64" | base64 -d > "$tmp/signing.jks"
 unset AGENT_KEYSTORE_B64
 "$bt/apksigner" sign --ks "$tmp/signing.jks" --ks-key-alias "${AGENT_KEY_ALIAS:-agent}" --ks-pass env:AGENT_KEYSTORE_PASSWORD --key-pass env:AGENT_KEYSTORE_PASSWORD --v2-signing-enabled true --v3-signing-enabled true --out "$tmp/signed.apk" "$input"
 unset AGENT_KEYSTORE_PASSWORD
else
 # Deliberately do not read or use production secrets when generating a test package.
 unset AGENT_KEYSTORE_B64 AGENT_KEYSTORE_PASSWORD AGENT_CERT_SHA256 AGENT_KEY_ALIAS
 keytool -genkeypair -keystore "$tmp/debug.jks" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=DemirGame temporary CI test,O=Android,C=US"
 "$bt/apksigner" sign --ks "$tmp/debug.jks" --ks-pass pass:android --key-pass pass:android --v2-signing-enabled true --v3-signing-enabled true --out "$tmp/signed.apk" "$input"
fi
"$bt/apksigner" verify --verbose --print-certs --min-sdk-version 23 "$tmp/signed.apk" > "$tmp/verify.txt"
grep -q 'Verified using v2 scheme.*: true' "$tmp/verify.txt"
grep -q 'Verified using v3 scheme.*: true' "$tmp/verify.txt"
actual="$(python3 "$(dirname "$0")/../scripts/apk-signing-cert.py" "$tmp/verify.txt")"
if [[ "$mode" == production && "$actual" != "$expected" ]]; then echo "Production signer differs from pinned SHA256; no APK emitted"; exit 1; fi
"$bt/zipalign" -c -P 16 4 "$tmp/signed.apk"
"$bt/aapt" dump badging "$tmp/signed.apk" | grep -F "package: name='$expected_package'"
unzip -tq "$tmp/signed.apk"
mv "$tmp/signed.apk" "$out/$filename"
(cd "$out"; sha256sum "$filename" > "$filename.sha256")
python3 - "$actual" "$kind" "$out/$filename.signing.json" <<'PYMETA'
import json,sys
with open(sys.argv[3],"w",encoding="utf-8") as f:
    json.dump({"certificate_sha256":sys.argv[1],"signing":sys.argv[2],
               "update_compatibility":"requires matching previous signer and package; Android installer decides",
               "device_install_verified":False},f,indent=2)
    f.write("\n")
PYMETA
printf 'Wrapper %s verified (%s signer); physical installation not tested.\n' "$filename" "$kind"
