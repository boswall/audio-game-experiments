#!/usr/bin/env bash
# Installs Piper (offline neural TTS) for the steward into .piper/ (gitignored), and voices
# from huggingface.co/rhasspy/piper-voices. The dev server's /__tts uses .piper/venv/bin/piper.
# Why not the standalone binary: it's from 2023 and can't read today's voice files (multi-codepoint
# phonemes like "aɪ"). Why uv: onnxruntime has no wheels for the system Python 3.15, so uv fetches
# a self-contained Python 3.12 into .piper/python.
#   scripts/piper-setup.sh                     # en_GB medium voices + cori-high (~750 MB)
#   scripts/piper-setup.sh en_US-ryan-high ... # specific voices
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/.piper"
VOICES_URL="https://huggingface.co/rhasspy/piper-voices/resolve/main"
mkdir -p "$DIR/voices"

if [[ ! -x "$DIR/venv/bin/piper" ]]; then
  echo "Installing piper-tts..."
  export UV_PYTHON_INSTALL_DIR="$DIR/python" UV_CACHE_DIR="$DIR/uv-cache"
  [[ -x "$DIR/bootstrap/bin/uv" ]] || { python3 -m venv "$DIR/bootstrap" && "$DIR/bootstrap/bin/pip" install -q uv; }
  "$DIR/bootstrap/bin/uv" venv -q --python 3.12 "$DIR/venv"
  VIRTUAL_ENV="$DIR/venv" "$DIR/bootstrap/bin/uv" pip install -q piper-tts
fi

if [[ $# -gt 0 ]]; then
  WANT=("$@")
else
  WANT=(en_GB-alan-medium en_GB-alba-medium en_GB-aru-medium en_GB-cori-medium en_GB-jenny_dioco-medium
        en_GB-northern_english_male-medium en_GB-semaine-medium en_GB-southern_english_female-medium
        en_GB-vctk-medium en_GB-cori-high)
fi

curl -fsL "$VOICES_URL/voices.json" -o "$DIR/voices.json"
for v in "${WANT[@]}"; do
  if [[ -f "$DIR/voices/$v.onnx" && -f "$DIR/voices/$v.onnx.json" ]]; then echo "have $v"; continue; fi
  # The voice's files (path inside the repo) come from the index.
  path=$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(next(k for k in d[sys.argv[2]]["files"] if k.endswith(".onnx")))' "$DIR/voices.json" "$v")
  echo "Downloading $v..."
  curl -fL --retry 3 "$VOICES_URL/$path" -o "$DIR/voices/$v.onnx.part" && mv "$DIR/voices/$v.onnx.part" "$DIR/voices/$v.onnx"
  curl -fsL --retry 3 "$VOICES_URL/$path.json" -o "$DIR/voices/$v.onnx.json"
done
echo "Piper ready: $DIR"
