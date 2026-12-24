#!/usr/bin/env bash
# Standard runner only; no API credentials, billing accounts, or model service.
set -euo pipefail
dir="${RUNNER_TEMP:?}/gda-local-cpu"
mkdir -p "$dir"
model="$dir/model.gguf"
# Model source: official Qwen Apache-2.0 GGUF; content pin from model pointer.
sha=cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046
url=https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/2ab9f8f42af02fc212effaef7c4850c885e965f4/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf
curl --fail --location --proto '=https' --connect-timeout 15 --max-time 180 --max-filesize 1500000000 --retry 1 "$url" -o "$model.partial"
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
printf 'GDA_LOCAL_MODEL_PATH=%s\n' "$model" >> "${GITHUB_ENV:?}"
