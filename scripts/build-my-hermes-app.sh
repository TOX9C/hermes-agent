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

NODE_BIN="/Users/apollo/.hermes/tools/node-26.15.1-darwin-arm64/bin"
PNPM_BIN="/Users/apollo/.hermes/tools/pnpm-12.15.0-darwin-arm64"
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

# Stop any running Hermes.app from this repo or ~/Applications before replacing binaries.
if pgrep -f "Hermes.app/Contents/MacOS/Hermes" >/dev/null 2>&1; then
  echo "→ Stopping running Hermes.app..."
  osascript -e 'tell application "Hermes" to quit' >/dev/null 2>&1 || true
  sleep 1
  pkill -f "$RELEASE_APP/Contents/MacOS/Hermes" >/dev/null 2>&1 || true
  pkill -f "$INSTALLED_APP/Contents/MacOS/Hermes" >/dev/null 2>&1 || true
  sleep 1
fi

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
  echo "→ Launching $TARGET..."
  open "$TARGET"
fi
