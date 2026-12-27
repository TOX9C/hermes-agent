# Custom Hermes branch guide

This guide describes the ownership, update, conflict, and release rules for `perf/my-hermes-build`.

Use `MY_HERMES_BUILD.md` for the current feature inventory and the file-level risk map. Use this guide for day-to-day branch operations.

## Branch ownership

The repository uses two remotes.

| Remote | Purpose | Branch to read |
| --- | --- | --- |
| `origin` | Official Hermes source | `origin/main` |
| `fork` | Personal backup and publishing remote | `fork/perf/my-hermes-build` |

Keep `origin/main` as the upstream reference. Keep `perf/my-hermes-build` as the product branch for the custom build.

Use short-lived feature branches for new work.

```text
origin/main
    └── perf/my-hermes-build
            └── feature/<short-name>
```

Do not develop custom work on `main`. Do not use `fork/main` as the upstream source.

## Local branch checks

Run these commands before editing or updating the branch.

```bash
cd /Users/apollo/.hermes/hermes-agent
git status --short --branch
git remote -v
git branch -vv
git log --oneline --decorate -12
```

The working tree must be clean before an upstream update. Commit or stash deliberate work first.

## Normal upstream update

The custom updater rehearses the merge before it changes the checkout. Start with the read-only check.

```bash
scripts/my-hermes-update.sh --check
```

If the rehearsal reports conflicts, stop. Read the report at `~/.hermes/logs/update_conflicts/latest-conflict.md`. The report names the local and upstream commits that touched each path.

If the rehearsal is clean, create a rollback tag and update the branch.

```bash
git tag "pre-upstream-sync-$(date +%Y%m%d-%H%M%S)"
hermes update
```

The update merges `origin/main` into the current custom branch. It does not switch the checkout to `origin/main`.

After the merge, run the focused checks and rebuild the app.

```bash
scripts/run_tests.sh tests/hermes_cli/test_update_customizations.py
cd apps/desktop
./node_modules/.bin/vitest run src/store/auto-update.test.ts
cd ../..
scripts/build-my-hermes-app.sh --launch
```

Push the updated branch to the personal fork after verification.

```bash
git push fork perf/my-hermes-build
```

## Conflict resolution

Resolve conflicts by file policy.

### Custom-only files

Keep the custom version when the file belongs to the redesign, avatars, custom build scripts, or conflict reporting.

Examples include `apps/desktop/src/app/redesign/`, the Grokbot avatar files, `scripts/my-hermes-update.sh`, and `hermes_cli/update_customizations.py`.

### Shared files

Resolve both sides by hand when the file contains custom behavior and upstream behavior.

Current shared hotspots include:

- `apps/desktop/electron/main.ts`
- `apps/desktop/src/app/chat/sidebar/portal/`
- `apps/desktop/src/app/chat/composer/`
- `apps/desktop/src/components/assistant-ui/thread/`
- `hermes_cli/web_server.py`
- `hermes_cli/web_routers/`
- `gateway/config_loader.py`
- `persistence_assembly.py`
- `tui_gateway/change_watcher.py`

Read the conflict report before editing a hotspot. Preserve the upstream fix and the custom behavior when both are valid.

### Upstream-only files

Take the upstream version unless the product has a documented reason to keep the local behavior.

Never resolve the whole merge with a global `ours` or `theirs` choice.

## Removing upstream behavior

Use a feature boundary or configuration setting when the behavior may return later.

If the behavior must stay removed, make the removal an explicit commit and add a behavior test. The test must assert what the user observes.

Avoid deleting shared upstream code when a narrow override or plugin can provide the same product behavior. Shared deletions create recurring conflicts whenever upstream edits the same path.

After every upstream merge, review intentional removals. A clean Git merge does not prove that an upstream addition should remain absent from the custom product.

## Rollback

List recent rollback tags.

```bash
git tag -l 'pre-upstream-sync-*' --sort=-creatordate | head -5
```

If the merge or rebuild fails, restore the last known good tag.

```bash
git reset --hard <pre-upstream-sync-tag>
```

Rebuild the app after the reset.

```bash
scripts/build-my-hermes-app.sh --launch
```

## Publishing and backup

Use `fork` for backup and publishing.

```bash
git push fork perf/my-hermes-build
```

Do not force-push the custom branch unless you have deliberately rewritten its history and checked every consumer of the branch.

## Current maintenance notes

- The current branch contains both desktop redesign work and backend performance work.
- The branch has shared-file conflicts with current upstream. Automatic updates stop before mutation when those conflicts exist.
- `scripts/my-hermes-update.sh --check` is the first command to run before every update.
- `MY_HERMES_BUILD.md` remains the feature and file-risk inventory.
- This guide is the operating procedure for the branch.
