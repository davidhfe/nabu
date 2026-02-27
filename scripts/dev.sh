#!/usr/bin/env bash
# Run both Go backend and Vite frontend in parallel.
# Kills any existing instances first for a clean start.
# Ctrl-C kills both.

set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Kill any existing instances
echo "Cleaning up old processes..."
lsof -ti:8080 | xargs kill -9 2>/dev/null || true
lsof -ti:5173 | xargs kill -9 2>/dev/null || true

cleanup() {
  kill 0 2>/dev/null
}
trap cleanup EXIT

echo "Starting Go backend on :8080..."
(cd "$ROOT/server" && go run .) &

echo "Starting Vite dev server on :5173..."
(cd "$ROOT/client" && npm run dev) &

wait
