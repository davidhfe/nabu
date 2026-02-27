#!/usr/bin/env bash
# Run both Go backend and Vite frontend in parallel.
# Ctrl-C kills both.

set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cleanup() {
  kill 0
}
trap cleanup EXIT

echo "Starting Go backend on :8080..."
(cd "$ROOT/server" && go run .) &

echo "Starting Vite dev server on :5173..."
(cd "$ROOT/client" && npm run dev) &

wait
