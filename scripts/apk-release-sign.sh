#!/usr/bin/env bash
# Run only in separate release job after verified-game-build artifact download.
# Never run or load generated source in this step; signing secrets stay here.
set -euo pipefail
apk="$(realpath "$1")"
out="$(realpath -m "$2")"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
: "${APK_KEYSTORE_B64:?Missing stable signing keystore (base64)}"
: "${APK_STORE_PASSWORD:?Missing stable signing store password}"
: "${APK_KEY_PASSWORD:?Missing stable signing key password}"
: "${APK_KEY_ALIAS:?Missing stable signing alias}"
: "${APK_CERT_SHA256:?Missing expected signing cert SHA256}"
expected="${APK_CERT_SHA256,,}"
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { echo "Expected SHA256 must contain 64 hex digits"; exit 1; }
[[ "$apk" != "$out" ]] && test -s "$apk" && test -s "$apk.sha256"
# Verify the same trusted build bytes that passed automated checks.
[[ "$(sha256sum "$apk" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$apk.sha256")" ]]
: "${ANDROID_HOME:?Android SDK required}"
set +x
umask 077
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
printf '%s' "$APK_KEYSTORE_B64" | base64 -d > "$temp/release.jks"
unset APK_KEYSTORE_B64
build_tools=""
while IFS= read -r candidate; do
    if [[ -x "$candidate/apksigner" && -x "$candidate/zipalign" && -x "$candidate/aapt2" ]]; then
        build_tools="$candidate"
        break
    fi
done < <(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -Vr)
: "${build_tools:?Android SDK build-tools missing}"
# Identity is read from the actual verified APK, with source-side manifest receipt cross-check.
"$build_tools/aapt2" dump badging "$apk" > "$temp/badging.txt"
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(json.dumps(d["identity"]))' "$apk.signing.json" > "$temp/identity.json"
python3 "$script_dir/apk-identity.py" verify "$temp/badging.txt" "$temp/identity.json"
"$build_tools/zipalign" -P 16 -f 4 "$apk" "$temp/aligned.apk"
"$build_tools/apksigner" sign --ks "$temp/release.jks" --ks-key-alias "$APK_KEY_ALIAS" --ks-pass env:APK_STORE_PASSWORD --key-pass env:APK_KEY_PASSWORD --v2-signing-enabled true --v3-signing-enabled true --out "$temp/signed.apk" "$temp/aligned.apk"
unset APK_STORE_PASSWORD APK_KEY_PASSWORD
"$build_tools/apksigner" verify --verbose --print-certs --min-sdk-version 24 "$temp/signed.apk" > "$temp/verify.txt"
grep -q "Verified using v2 scheme.*: true" "$temp/verify.txt"
grep -q "Verified using v3 scheme.*: true" "$temp/verify.txt"
actual="$(python3 "$script_dir/apk-signing-cert.py" "$temp/verify.txt")"
[[ "$actual" = "$expected" ]] || { echo "Signer fingerprint does not match pinned certificate"; exit 1; }
grep -q '^Number of signers: 1$' "$temp/verify.txt"
"$build_tools/zipalign" -c -P 16 4 "$temp/signed.apk"
python3 "$script_dir/apk-native-check.py" "$temp/signed.apk"
unzip -tq "$temp/signed.apk"
"$build_tools/aapt2" dump badging "$temp/signed.apk" > "$temp/final-badging.txt"
python3 "$script_dir/apk-identity.py" verify "$temp/final-badging.txt" "$temp/identity.json"
mv "$temp/signed.apk" "$out"
(cd "$(dirname "$out")" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
python3 - "$actual" "$out.signing.json" "$apk.sha256" "$out.sha256" "$temp/identity.json" <<'PYMETA'
import json, sys
with open(sys.argv[2], "w", encoding="utf-8") as stream:
    json.dump({"signing":"configured-stable-key","identity":json.load(open(sys.argv[5], encoding="utf-8")),"certificate_sha256":sys.argv[1],
               "source_apk_sha256":open(sys.argv[3], encoding="utf-8").read().split()[0],
               "apk_sha256":open(sys.argv[4], encoding="utf-8").read().split()[0],
               "update_compatibility":"requires matching previous certificate and package ID",
               "device_install_verified":False},stream,indent=2)
    stream.write("\n")
PYMETA
