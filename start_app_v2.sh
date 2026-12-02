#!/usr/bin/env bash
# Preview launcher for the PayPulse Vite frontend.
#
# - Fails fast with a concise error when dependencies are missing or when Vite
#   exits before reporting that it is ready.
# - A SIGTERM sent to the launcher (Preview stopping or replacing it) is an
#   intentional stop: Vite is shut down gracefully and the launcher exits 0.
# - Vite exiting on its own after becoming ready is unexpected and keeps a
#   nonzero exit code.
# - Starting again on the same port replaces the previous launcher for that port.
#
# Environment: PORT / FRONTEND_PORT / VITE_PORT (default 3000),
# VITE_READY_TIMEOUT (seconds, default 60). Extra arguments go to Vite.
set -uo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_HINT="Run: pnpm install --frozen-lockfile"
READY_TIMEOUT="${VITE_READY_TIMEOUT:-60}"
STOP_GRACE_SECONDS=10
VITE_PID=""
TAIL_PID=""
HEALTH_PID=""
LOG=""
PID_FILE=""

fail() {
  local message=$1 hint=${2:-} code=${3:-1}
  echo "[launcher] ERROR: $message" >&2
  [ -z "$hint" ] || echo "[launcher] Fix: $hint" >&2
  exit "$code"
}

# Sends SIGTERM, waits up to STOP_GRACE_SECONDS, then SIGKILLs.
terminate() {
  local pid=$1 _
  kill -TERM "$pid" 2>/dev/null || return 0
  for _ in $(seq 1 $((STOP_GRACE_SECONDS * 4))); do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.25
  done
  kill -KILL "$pid" 2>/dev/null
}

cleanup() {
  if [ -n "$PID_FILE" ] && [ "$(cat "$PID_FILE" 2>/dev/null)" = "$$" ]; then
    rm -f "$PID_FILE"
  fi
  [ -z "$VITE_PID" ] || kill "$VITE_PID" 2>/dev/null
  [ -z "$HEALTH_PID" ] || kill "$HEALTH_PID" 2>/dev/null
  [ -z "$TAIL_PID" ] || kill "$TAIL_PID" 2>/dev/null
  [ -z "$LOG" ] || rm -f "$LOG"
}

# Intentional stop: shut Vite down gracefully and report success.
on_stop_signal() {
  trap '' TERM INT
  echo "[launcher] Stop requested; shutting down Vite."
  if [ -n "$VITE_PID" ]; then
    terminate "$VITE_PID"
    wait "$VITE_PID" 2>/dev/null
    VITE_PID=""
  fi
  if [ -n "$HEALTH_PID" ]; then
    terminate "$HEALTH_PID"
    wait "$HEALTH_PID" 2>/dev/null
    HEALTH_PID=""
  fi
  echo "[launcher] Stopped."
  exit 0
}

trap cleanup EXIT
trap on_stop_signal TERM
trap 'exit 130' INT

# Waits for the log streamer so Vite's last lines print before our message.
flush_output() {
  [ -z "$TAIL_PID" ] || wait "$TAIL_PID" 2>/dev/null
  TAIL_PID=""
}

# Picks a fix hint for the most common Vite startup failures.
hint_for_log() {
  if grep -qiE "already in use|EADDRINUSE" "$LOG"; then
    echo "Another process is using the dev server port; stop it or set PORT to a free port."
  elif grep -qiE "Cannot find (module|package)|ERR_MODULE_NOT_FOUND|Failed to resolve" "$LOG"; then
    echo "$INSTALL_HINT"
  fi
}

cd "$APP_DIR" || fail "Cannot open $APP_DIR."
[ -f package.json ] || fail "package.json not found in $APP_DIR."
[[ "$READY_TIMEOUT" =~ ^[1-9][0-9]*$ ]] ||
  fail "VITE_READY_TIMEOUT must be a positive number of seconds (got '$READY_TIMEOUT')."
command -v node >/dev/null 2>&1 || fail "Node.js is not installed or not on PATH."
[ -d node_modules ] || fail "Dependencies are missing (no node_modules)." "$INSTALL_HINT"
[ -x node_modules/.bin/vite ] || fail "Vite is not installed in node_modules." "$INSTALL_HINT"

# Atoms Preview runs this workspace with the full-stack contract: the site is
# served on port 3000 and readiness also requires GET /health on port 8000.
# PayPulse's own API is deployed separately, so a minimal health responder
# stands in for the backend port.
DEV_PORT="${VITE_PORT:-${FRONTEND_PORT:-${PORT:-3000}}}"
HEALTH_PORT="${BACKEND_PORT:-8000}"
[[ "$HEALTH_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || fail "Invalid backend health port '$HEALTH_PORT'."
[[ "$DEV_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || fail "Invalid dev server port '$DEV_PORT'."
export PORT="$DEV_PORT"

# Replaces the previous instance on this port instead of colliding with it.
# Only this project's launcher and Vite processes for DEV_PORT are stopped.
stop_previous_instance() {
  local pid
  if [ -f "$PID_FILE" ]; then
    pid="$(cat "$PID_FILE" 2>/dev/null)"
    if [[ "$pid" =~ ^[0-9]+$ ]] && [ "$pid" != "$$" ] &&
      tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -q "start_app_v2.sh"; then
      echo "[launcher] Stopping previous launcher on port $DEV_PORT (PID $pid)."
      terminate "$pid"
    fi
  fi
  command -v lsof >/dev/null 2>&1 || return 0
  for pid in $(lsof -t -iTCP:"$DEV_PORT" -sTCP:LISTEN -iTCP:"$HEALTH_PORT" -sTCP:LISTEN 2>/dev/null | sort -u); do
    [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$APP_DIR" ] || continue
    tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -qE "vite|paypulse-preview-health" || continue
    echo "[launcher] Stopping stray preview server (PID $pid)."
    terminate "$pid"
  done
}

# Answers GET /health with 200 so Preview's backend readiness check passes.
start_health_server() {
  node -e '
    const port = Number(process.argv[1]);
    require("http").createServer((req, res) => {
      const ok = req.url === "/health" || req.url.startsWith("/health?");
      res.writeHead(ok ? 200 : 404, { "content-type": "application/json" });
      res.end(ok ? "{\"status\":\"ok\"}" : "{\"error\":\"not found\"}");
    }).on("error", (e) => { console.error(e.message); process.exit(1); })
      .listen(port, "0.0.0.0");
  ' "$HEALTH_PORT" paypulse-preview-health &
  HEALTH_PID=$!
  local _
  for _ in $(seq 1 40); do
    curl -sf -o /dev/null "http://127.0.0.1:$HEALTH_PORT/health" && return 0
    kill -0 "$HEALTH_PID" 2>/dev/null || break
    sleep 0.25
  done
  fail "Health endpoint could not start on port $HEALTH_PORT." \
    "Another process may be using port $HEALTH_PORT; stop it or set BACKEND_PORT."
}

PID_FILE="$APP_DIR/node_modules/.cache/start_app_v2.$DEV_PORT.pid"
stop_previous_instance
mkdir -p "$(dirname "$PID_FILE")" && echo "$$" >"$PID_FILE"
start_health_server
echo "[launcher] Health endpoint ready on port $HEALTH_PORT."
echo "[launcher] Starting Vite on port $DEV_PORT."

LOG="$(mktemp -t vite-launch.XXXXXX)" || fail "Cannot create a temporary log file."
node_modules/.bin/vite --host 0.0.0.0 --port "$DEV_PORT" --strictPort "$@" >"$LOG" 2>&1 &
VITE_PID=$!
tail -n +1 -f --pid="$VITE_PID" "$LOG" &
TAIL_PID=$!

deadline=$((SECONDS + READY_TIMEOUT))
until sed 's/\x1b\[[0-9;]*m//g' "$LOG" | grep -qE "ready in [0-9]"; do
  if ! kill -0 "$VITE_PID" 2>/dev/null; then
    wait "$VITE_PID"
    code=$?
    VITE_PID=""
    flush_output
    [ "$code" -ne 0 ] || code=1
    fail "Vite exited (code $code) before becoming ready." "$(hint_for_log)" "$code"
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    fail "Vite did not become ready within ${READY_TIMEOUT}s." "$(hint_for_log)"
  fi
  sleep 0.25
done

echo "[launcher] Vite is ready."
# A trapped SIGTERM interrupts this wait and runs on_stop_signal (exit 0).
wait "$VITE_PID"
code=$?
VITE_PID=""
flush_output
[ "$code" -ne 0 ] || code=1
fail "Vite stopped unexpectedly (code $code) while the launcher was running." "$(hint_for_log)" "$code"
