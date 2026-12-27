#!/usr/bin/env bash
set -euo pipefail

# Conflict-safe updater wrapper for your custom Hermes build (perf/my-hermes-build).
# Usage:
#   scripts/my-hermes-update.sh             # Rehearse & run `hermes update`, rebuild app if needed
#   scripts/my-hermes-update.sh --check     # Dry-run: fetch origin/main & rehearse merge with zero mutation
#   scripts/my-hermes-update.sh --backup    # Push current custom branch to `fork` remote after check/update

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HERMES_ROOT="$HOME/.hermes"
PYTHON_BIN="$REPO_ROOT/.venv/bin/python"
[[ -x "$PYTHON_BIN" ]] || PYTHON_BIN="python3"

CHECK_ONLY=0
BACKUP_FORK=0
EXTRA_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --check|--dry-run) CHECK_ONLY=1 ;;
    --backup) BACKUP_FORK=1 ;;
    -h|--help)
      sed -n '3,7p' "$0"
      exit 0
      ;;
    *) EXTRA_ARGS+=("$arg") ;;
  esac
done

CURRENT_BRANCH="$(git -C "$REPO_ROOT" branch --show-current)"
echo "☤ Custom Hermes Updater"
echo "  Repo:   $REPO_ROOT"
echo "  Branch: $CURRENT_BRANCH ($(git -C "$REPO_ROOT" rev-parse --short HEAD))"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  echo "→ Fetching origin/main (read-only rehearsal)..."
  git -C "$REPO_ROOT" fetch origin main --quiet

  BEHIND="$(git -C "$REPO_ROOT" rev-list HEAD..origin/main --count)"
  AHEAD="$(git -C "$REPO_ROOT" rev-list origin/main..HEAD --count)"
  echo "  Custom commits ahead of origin/main: $AHEAD"
  echo "  Upstream commits ahead of this branch: $BEHIND"

  if [[ "$BEHIND" -eq 0 ]]; then
    echo "✓ Already up to date with origin/main!"
    exit 0
  fi

  PYTHONPATH="$REPO_ROOT" "$PYTHON_BIN" - "$REPO_ROOT" "$HERMES_ROOT" "$CURRENT_BRANCH" << 'PY'
import sys
from pathlib import Path
from hermes_cli.update_customizations import rehearse_custom_branch_merge, write_conflict_report

repo = Path(sys.argv[1])
hermes_root = Path(sys.argv[2])
branch = sys.argv[3]

rehearsal = rehearse_custom_branch_merge(
    ["git"], repo, current_branch=branch, target_ref="origin/main"
)
if rehearsal.git_error:
    print(f"✗ Merge rehearsal error: {rehearsal.git_error}")
    sys.exit(1)

if rehearsal.has_conflicts:
    report_path = write_conflict_report(rehearsal, hermes_root=hermes_root)
    md_path = report_path.with_suffix(".md")
    latest_md = report_path.parent / "latest-conflict.md"
    print("✗ Dry-run detected conflicts — `hermes update` would stop safely without changing your files.")
    print("  Conflicting files:")
    for p in rehearsal.conflicting_paths:
        print(f"    - {p}")
    print(f"  Markdown conflict log: {md_path}")
    print(f"  Latest conflict log:   {latest_md}")
    print(f"  JSON conflict report:  {report_path}")
    print(f"  Guide:                 {repo / 'MY_HERMES_BUILD.md'}")
    sys.exit(2)

print("✓ Merge rehearsal is 100% CLEAN — safe to run `hermes update`!")
PY
  exit $?
fi

# Full update via built-in `hermes update` (uses updates.parked_branch_strategy: update_in_place).
BEFORE_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"
hermes update "${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}"
AFTER_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD)"

# Ensure the installed ~/Applications/Hermes.app matches the new HEAD commit.
INSTALLED_STAMP="$HOME/Applications/Hermes.app/Contents/Resources/install-stamp.json"
NEEDS_PACK=0
if [[ ! -f "$INSTALLED_STAMP" ]]; then
  NEEDS_PACK=1
elif ! grep -q "\"commit\": \"$AFTER_SHA\"" "$INSTALLED_STAMP" 2>/dev/null; then
  NEEDS_PACK=1
fi

if [[ "$BEFORE_SHA" != "$AFTER_SHA" || "$NEEDS_PACK" -eq 1 ]]; then
  echo "→ Refreshing custom Hermes.app for $(git -C "$REPO_ROOT" rev-parse --short HEAD)..."
  "$REPO_ROOT/scripts/build-my-hermes-app.sh"
fi

if [[ "$BACKUP_FORK" -eq 1 ]]; then
  echo "→ Backing up $CURRENT_BRANCH to fork remote..."
  git -C "$REPO_ROOT" push fork "$CURRENT_BRANCH"
fi

echo "✓ Custom Hermes build is up to date!"
