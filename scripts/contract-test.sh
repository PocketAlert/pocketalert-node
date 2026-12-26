#!/usr/bin/env bash
# Runs the contract tests against a Prism mock of spec/openapi.json.
# PORT overrides the default 4011.
set -euo pipefail

PORT="${PORT:-4011}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG="$(mktemp -t prism.XXXXXX)"

cd "$ROOT"

# Job control puts Prism in its own process group, so the whole npx tree can be stopped at once.
set -m
npx -y @stoplight/prism-cli@5 mock --errors -h 127.0.0.1 -p "$PORT" spec/openapi.json >"$LOG" 2>&1 &
PRISM_PID=$!
set +m

cleanup() {
  kill -TERM -- "-$PRISM_PID" 2>/dev/null || kill -TERM "$PRISM_PID" 2>/dev/null || true
  wait "$PRISM_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT

echo "Waiting for Prism on port $PORT..."
for _ in $(seq 1 120); do
  if ! kill -0 "$PRISM_PID" 2>/dev/null; then
    echo "Prism exited early:" >&2
    cat "$LOG" >&2
    exit 1
  fi
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/v1/devices"; then
    break
  fi
  sleep 0.5
done

if ! curl -s -o /dev/null "http://127.0.0.1:$PORT/v1/devices"; then
  echo "Prism did not start within 60 s:" >&2
  cat "$LOG" >&2
  exit 1
fi

status=0
PRISM_URL="http://127.0.0.1:$PORT" npm run --silent test:contract || status=$?

if [ "$status" -ne 0 ]; then
  echo "--- Prism log (last 80 lines) ---" >&2
  tail -n 80 "$LOG" >&2
fi
exit "$status"
