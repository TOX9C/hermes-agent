#!/usr/bin/env bash
set -euo pipefail

# Build, pack, and install your custom Hermes Desktop macOS app from perf/my-hermes-build.
# Usage:
#   scripts/build-my-hermes-app.sh [--launch] [--skip-install]

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="$REPO_ROOT/apps/desktop"
RELEASE_APP="$DESKTOP_DIR/release/mac-arm64/Hermes.app"
USER_APPS_DIR="$HOME/Applications"
INSTALLED_APP="$USER_APPS_DIR/Hermes.app"
DESKTOP_INSTALL_RECORD="$HOME/.hermes/desktop-installed-apps.json"

NODE_BIN="$HOME/.hermes/tools/node-26.15.1-darwin-arm64/bin"
PNPM_BIN="$HOME/.hermes/tools/pnpm-12.15.0-darwin-arm64"
if [[ -d "$NODE_BIN" ]]; then
  export PATH="$NODE_BIN:$PNPM_BIN:$PATH"
fi
unset ELECTRON_RUN_AS_NODE

LAUNCH=0
SKIP_INSTALL=0
for arg in "$@"; do
  case "$arg" in
    --launch) LAUNCH=1 ;;
    --skip-install) SKIP_INSTALL=1 ;;
    -h|--help)
      sed -n '3,6p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

echo "☤ Building custom Hermes Desktop app..."
echo "  Repo:   $REPO_ROOT"
echo "  Branch: $(git -C "$REPO_ROOT" branch --show-current)"
echo "  Commit: $(git -C "$REPO_ROOT" rev-parse --short HEAD)"
echo "  Node:   $(node -v)"

app_running() { pgrep -f "$1/Contents/MacOS/Hermes" >/dev/null 2>&1; }

# Quit Hermes and wait until it is gone; stop it by force only when it will not leave.
stop_app() {
  app_running "Hermes.app" || return 0
  echo "→ Stopping running Hermes.app..."
  osascript -e 'tell application "Hermes" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 25); do
    app_running "$RELEASE_APP" || app_running "$INSTALLED_APP" || return 0
    sleep 0.2
  done
  pkill -f "$RELEASE_APP/Contents/MacOS/Hermes" >/dev/null 2>&1 || true
  pkill -f "$INSTALLED_APP/Contents/MacOS/Hermes" >/dev/null 2>&1 || true
  sleep 1
}

# "current" (runs this commit), "stale" (runs another one) or "none" (no gateway running).
gateway_code() {
  python3 - "$HOME/.hermes/gateway_state.json" "$(git -C "$REPO_ROOT" rev-parse HEAD)" << 'PY'
import json, os, sys
try:
    with open(sys.argv[1], encoding="utf-8") as handle:
        state = json.load(handle)
    os.kill(int(state["pid"]), 0)
except (OSError, ValueError, KeyError, TypeError):
    print("none")
else:
    ready = state.get("gateway_state") == "running" and state.get("code_sha") == sys.argv[2]
    print("current" if ready else "stale")
PY
}

# Move the gateway to the new code while the old app is still open. Otherwise the new app finds
# the old gateway, restarts it, and stays on its loading screen until that is done.
refresh_gateway() {
  [[ "$(gateway_code)" == "stale" ]] || return 0
  echo "→ Restarting the gateway on the new code..."
  if ! "$HOME/.local/bin/hermes" gateway restart >/dev/null 2>&1; then
    echo "  It did not restart; the app will do it when it opens."
    return 0
  fi
  for _ in $(seq 1 120); do
    [[ "$(gateway_code)" == "current" ]] && return 0
    sleep 0.5
  done
  echo "  It is still finishing its work; the app will connect when it is ready."
}

# The installed app keeps running during the build. Only a copy running from the build folder
# has to close first, because the build replaces its files.
if app_running "$RELEASE_APP"; then stop_app; fi

cd "$DESKTOP_DIR"
node "$REPO_ROOT/scripts/build/electron-runtime.mjs" --source "$REPO_ROOT"
pnpm run pack

if [[ ! -d "$RELEASE_APP" ]]; then
  echo "✗ Expected packaged app missing at: $RELEASE_APP" >&2
  exit 1
fi

echo "✓ Packed app: $RELEASE_APP"

if [[ "$SKIP_INSTALL" -eq 0 ]]; then
  mkdir -p "$USER_APPS_DIR"
  STAGE_APP="$USER_APPS_DIR/.Hermes.app.staging.$$"
  rm -rf "$STAGE_APP"
  ditto "$RELEASE_APP" "$STAGE_APP"
  refresh_gateway
  stop_app
  rm -rf "$INSTALLED_APP"
  mv "$STAGE_APP" "$INSTALLED_APP"
  # Record ownership so future `hermes update` runs automatically refresh ~/Applications/Hermes.app.
  python3 - "$INSTALLED_APP" "$DESKTOP_INSTALL_RECORD" << 'PY'
import json, os, sys
from pathlib import Path
app_path, rec_path = sys.argv[1], Path(sys.argv[2])
rec_path.parent.mkdir(parents=True, exist_ok=True)
data = {}
if rec_path.exists():
    try:
        data = json.loads(rec_path.read_text(encoding="utf-8"))
    except Exception:
        data = {}
apps = data.get("apps") if isinstance(data.get("apps"), list) else []
if app_path not in apps:
    apps.append(app_path)
data["apps"] = apps
tmp = rec_path.with_suffix(".tmp")
tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
os.replace(tmp, rec_path)
PY
  echo "✓ Installed app: $INSTALLED_APP"
fi

if [[ "$LAUNCH" -eq 1 ]]; then
  TARGET="$INSTALLED_APP"
  [[ "$SKIP_INSTALL" -eq 1 ]] && TARGET="$RELEASE_APP"
  stop_app
  echo "→ Launching $TARGET..."
  open "$TARGET"
fi
