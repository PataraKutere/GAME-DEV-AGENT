#!/usr/bin/env bash
# Standard runner only; no API credentials, billing accounts, or model service.
set -euo pipefail
dir="${RUNNER_TEMP:?}/gda-local-cpu"
mkdir -p "$dir"
model="$dir/model.gguf"
# Model source: official Qwen Apache-2.0 GGUF; content pin from model pointer.
variant="${GDA_LOCAL_MODEL_VARIANT:-1.5b}"
case "$variant" in
  1.5b)
    sha=cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046
    url=https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/2ab9f8f42af02fc212effaef7c4850c885e965f4/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf
    limit=1500000000 ;;
  7b)
    # Refuse larger or billable runner types; require adequate available RAM.
    awk '/MemTotal:/{exit !($2>=10000000)}' /proc/meminfo
    sha=509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c
    url=https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/13fb94bfda8c8cf22497dc57b78f391a9acb426a/qwen2.5-coder-7b-instruct-q4_k_m.gguf
    limit=5100000000 ;;
  *) echo "Unsupported local CPU model";exit 1 ;;
esac
curl --fail --location --proto '=https' --connect-timeout 15 --max-time 240 --max-filesize "$limit" --retry 1 "$url" -o "$model.partial"
echo "$sha  $model.partial" | sha256sum -c -
mv "$model.partial" "$model"
# Official project PyPI source; CPU only. Bounded compiler parallelism, no GPU service.
# Prefer the project's official CPU wheel; if there is no compatible wheel,
# use the previously verified pinned PyPI source build. No third-party wheel index.
mkdir -p "$dir/wheel"
if timeout 45 python -m pip download --no-deps --only-binary=:all: --index-url https://abetlen.github.io/llama-cpp-python/whl/cpu -d "$dir/wheel" 'llama-cpp-python==0.3.38'; then
  wheels=("$dir"/wheel/*.whl)
  test "${#wheels[@]}" -eq 1
  timeout 90 python -m pip install --disable-pip-version-check --no-cache-dir "${wheels[0]}"
else
  CMAKE_ARGS="-DGGML_CUDA=OFF -DGGML_NATIVE=OFF" CMAKE_BUILD_PARALLEL_LEVEL=2 timeout 420 python -m pip install --disable-pip-version-check --no-cache-dir 'llama-cpp-python==0.3.38'
fi
python -c 'from llama_cpp import Llama; print("Local llama runtime available")'
printf 'GDA_LOCAL_MODEL_PATH=%s\nGDA_LOCAL_MODEL_VARIANT=%s\n' "$model" "$variant" >> "${GITHUB_ENV:?}"
