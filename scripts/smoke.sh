#!/usr/bin/env bash
# Loads the game in headless Chrome for a few seconds (audio autoplay allowed)
# and fails if the page logs any JS error. Needs `npm run dev` running.
#   npm run smoke            # baseline
set -euo pipefail
EXP="${1:-baseline}"
URL="http://localhost:5173/?exp=${EXP}&autostart&fresh"
CHROME="$(command -v google-chrome || command -v chromium || command -v chromium-browser)"
PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT

curl -sf -o /dev/null http://localhost:5173/ || { echo "dev server not running on :5173 (npm run dev)"; exit 2; }

LOG="$PROFILE/log.txt"
timeout 20 "$CHROME" --headless=new --user-data-dir="$PROFILE" --no-first-run \
  --autoplay-policy=no-user-gesture-required --enable-logging=stderr --v=0 \
  --virtual-time-budget=8000 --dump-dom "$URL" >/dev/null 2>"$LOG" || true

if grep -E 'CONSOLE.*(Uncaught|Error|error)' "$LOG"; then
  echo "SMOKE FAIL ($EXP): errors above"
  exit 1
fi
echo "SMOKE OK ($EXP) — no console errors"
grep -E 'CONSOLE' "$LOG" | head -20 || true
