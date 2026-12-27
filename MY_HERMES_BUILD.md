# My Custom Hermes Build (`perf/my-hermes-build`)

> **For future agents and maintainers:** Read this file first before editing, building, or updating this repository.
> This branch bundles personal **performance optimizations**, the **Portal / Grokball desktop redesign**, **animated agent characters + Avatar Studio**, and a **conflict-safe, automatic custom-branch updater** into a single self-owned macOS desktop app.

For the day-to-day branch procedure, read [`CUSTOM_BRANCH_GUIDE.md`](CUSTOM_BRANCH_GUIDE.md). This file remains the feature inventory and conflict-risk map.

---

## Quick Facts

| Item | Value |
|---|---|
| **Repository** | `~/.hermes/hermes-agent` |
| **Custom branch** | `perf/my-hermes-build` |
| **Upstream remote** | `origin` (`https://github.com/NousResearch/hermes-agent.git`, branch `main`) |
| **Personal fork remote** | `fork` (`https://github.com/TOX9C/hermes-agent.git`) |
| **Packaged macOS app** | `~/.hermes/hermes-agent/apps/desktop/release/mac-arm64/Hermes.app` |
| **Installed macOS app** | `~/Applications/Hermes.app` (synced automatically by `scripts/build-my-hermes-app.sh` and `hermes update`) |
| **Updater strategy** | `updates.parked_branch_strategy: "update_in_place"` in `~/.hermes/config.yaml` |
| **Conflict logs** | `~/.hermes/logs/update_conflicts/latest-conflict.md` (plus timestamped `.md` & `.json`) |
| **Other update failures** | `~/.hermes/logs/update_failures/*.md` |
| **Node / pnpm toolchain** | `~/.hermes/tools/node-26.15.1-darwin-arm64/bin` & `~/.hermes/tools/pnpm-12.15.0-darwin-arm64/bin` |
| **Python test venv** | `~/.hermes/hermes-agent/.venv/bin/python` |

---

## What Is Customized on This Branch

### 1. Performance Suite (Electron Main, Gateway, Agent Core, Lazy Locales)
- **Commits:** `ca7f7e514c`, `f24c55d1b6`
- **Electron main & IPC:** faster startup, async `fs.promises.mkdir` in `apps/desktop/electron/fs-ipc.ts`, streamlined `local-gateway.ts`, `main.ts`, `default-plugins-preflight.ts`, `managed-connection-update-gate.ts`, `managed-ssh-update.ts`, `ssh-utils.ts`, and `preview-signins-ipc.ts`.
- **Locale text is upstream's again.** An earlier split of non-English copy into `*-locales.ts` files was reverted: it touched over 100 shared files and caused most merge conflicts.
- **Agent / Gateway core:** optimized `agent/anthropic_credentials.py`, `agent/conversation_compression.py`, `agent/model_metadata.py`, `agent/models_dev.py`, `agent/status_constants.py`, and `agent/turn_context.py`.

- **Gateway start:** the plugin catalog and YAML files are parsed once and kept (`hermes_yaml.py`, `hermes_cli/plugin_catalog.py`). On a 12-profile home it was ready in about 5 s instead of 7.5 s.
- **Working characters:** the shared frame loop in `patches/@bible-strong__avatar-react@1.3.0.patch` sleeps between frames while a face only shows "working". Keep continuous CSS animations out of the working row: each one redraws the whole window at display rate.
- **Idle backend:** `tui_gateway/change_watcher.py` checks every agent for changes twice a second, so a small cost there runs all day. Poll one setting with `load_user_config_section`, which copies only that section; `_load_cfg` copies the agent's whole settings file.
- **Updating:** `scripts/build-my-hermes-app.sh` builds and restarts the gateway while the old app is open, then swaps it. The app is away for about 7 s, and its first launch takes about 3 s instead of 33 s.
- **Running the Python tests:** use a separate `git clone` outside `~/.hermes`. In this checkout, and in a linked worktree of it, the real-home guard fails many tests that are fine.
- **Searches from the home folder:** `tools/builtin/files/search.py` skips network mounts (OrbStack container files, SMB shares) when an agent searches the home folder or above, and says so in the result; searching a mount by its own path still works. Zero-match hints share one 5 s allowance. A search with no match took 60-120 s and now takes about 6 s; one with matches takes about 0.3 s. The `@file` list (`tui_gateway/methods_complete_helpers.py`) skips the same mounts, which had filled 17,908 of its 20,000 entries.

### 2. Portal / Grokball Desktop UI Redesign
- **Calm monochrome dark & light themes:** layered primarily through dedicated stylesheets in `apps/desktop/src/app/redesign/`:
  - `tokens/theme.css` — every colour and size of this look, light and dark, in one place. **Change a colour here, not in the sheets below.**
  - `grokball-overrides.css` — sidebar hierarchy, overview pane, monochrome toast & segmented control polish, settings home pill CTA, emerald `Ready` dot.
  - `sidebar-parity.css` & `sidebar-list.css` — Grokbot-style roster rhythm, centered pinned agent tiles, calm search input, drag-to-pin/reorder.
  - `conversation-parity.css` — message bubbles, nested recessed composer task tray, dark/light `.tooltip-bubble`, and 5-beat agent-working animation.
  - `portal-rail.tsx` / `portal-rail.css` & `apps/desktop/src/app/shell/portal-titlebar.tsx` — left icon rail and unified top titlebar (`Settings` tab label, open chat tabs with agent avatars, history back/forward).
- **Pinned agents stay duplicated:** pinned agents appear in both the top pinned shelf (`portal-pinned-agent-tiles.tsx`) and their regular lower groups (`portal-agent-groups.tsx`).
- **One selected agent:** tiles and rows decide with the same `viewedAgentKeyOf`, so a pinned agent and its row always agree.
- **Sidebar names:** `Name · Role` labels put the role on the second line; row buttons appear over the row on hover and take no width from the name.
- **Conversation:** `portal-conversation-header.tsx` is a 52px bar with the agent's avatar once a chat has messages; the large avatar shows only in an empty chat. Reading widths are upstream's (60rem / 75rem / full, from the chat-width setting).
- **Running turns stay short:** only the last 3 steps show while an agent works, behind an "N earlier steps" line (`LIVE_STEPS` in `thread/turn-work-fold.tsx`). When the turn ends, all of its steps fold away. Classic is unchanged.
- **Old progress notes fold too:** once steps fold, only the newest short note stays in view; reports, lists, links and the newest text always stay (`foldedNotes` in `thread/turn-work-fold.tsx`). A finished turn keeps a "Worked for" line when it hides notes.
- **One status line above the message box:** what the agent is doing, with tasks, queue, agents and background work as small buttons that open above it (`conversation-parity.css`, "One bar"). Waiting on a model reads "Waiting for <model>" with a running clock (also while another window has focus), and the full text on hover.
- **Chat switches paint once:** the first screen, or your saved reading position, is filled before the chat is shown (`thread/use-cover-restored-screen.ts`), and restoring a position no longer dims the message box. The restore also accepts the sub-pixel clamp of a fractional zoom as its own scroll (`onScroll` in `thread/list.tsx`); before, any zoom but 100% could drop it and paint one frame in the wrong place. `e2e/session-switch-paint.spec.ts` checks every painted frame of a switch. A chat left on an older history page (rail jump) reopens on that page. While a first open is still loading, the saved position is kept and the cover may last up to 1 s. The old chat stays on screen until the new one is ready (`held-screen.tsx`, 0.7 s at most), so no empty pane shows between them. The "Previous tasks" row comes in with the transcript, and the composer buttons do not blink grey. After a relaunch, a chat left on an older history page opens at its latest message.
- **Task card never scrolls by itself:** 3 tasks around the current one, then "Show all" (`TODO_WINDOW_SIZE` in `status-stack/todo-window.tsx`).
- **Every chat gets its own tab.** Opening a chat jumps to its tab, else fills a blank new chat, else adds a tab in the split you last used. It never replaces an open chat, in Simple mode too (`src/store/main-chat-tab.ts`, `openChatInTab` in `src/app/open-session.ts`).
- **Title-bar tabs close like browser tabs:** ✕, middle-click, ⌘-click, Delete, ⌘W or the right-click menu close exactly that tab. Closing one in the background leaves you where you are, and the last one closes to a blank chat.
- **Tabs of all agents stay open** when the active agent changes. They are still stored per agent, and still separate per connection (`src/store/session-states/tile-buckets.ts`).
- **"+" follows the agent in front** and reuses that agent's blank tab (`src/app/chat/new-session-tab.ts`).
- **Agent Inbox is read-only:** the `ping-me` session (`local-agent-inbox`) has no message box, reconnect notice or "Resume failed" toast (`src/store/notification-feed.ts`).
- **Smooth vector icons everywhere:** pixel icon swap removed in `apps/desktop/src/components/ui/pixel-icon.tsx`, `apps/desktop/src/components/ui/codicon.tsx`, and `apps/desktop/src/lib/icons.ts` — all legacy icon names render smooth Tabler vectors.
- **Clean cold-boot / reload transition:**
  - Single themed wing boot shell in `apps/desktop/index.html` with unlayered `border: 0 none; outline: none` reset (prevents Electron 44 incremental style-recalc white outlines) and explicit `px` dimensions.
  - `apps/desktop/src/themes/context.tsx` persists Portal's `#111111` / `#ffffff` boot background instead of the old blue-ish `#090917`.
  - `apps/desktop/src/components/gateway-connecting-overlay.tsx` & `apps/desktop/src/main.tsx` keep one centered loading surface until React commits cleanly.
- **Page spacing & polish fixes:** consistent bordered refresh button in `apps/desktop/src/app/inbox/index.tsx`, wider table spacing in `apps/desktop/src/app/library/library.css`, deduplicated color swatches in `Name & color`.

### 3. 5-Beat Agent-Working Liquid Morph Animation
- **Files:** `apps/desktop/src/app/chat/composer/status-stack/working-row.tsx`, `working-row.test.tsx`, `index.tsx`, `apps/desktop/src/components/assistant-ui/thread/status.tsx`, and `apps/desktop/src/app/redesign/conversation-parity.css`.
- **Behavior:** nested inside the recessed composer tray above the composer card. The active agent's avatar rises in, splits into 3 accent-colored wave dots, merges back into the living avatar, and cross-fades the shimmering activity label. Automatically respects `prefers-reduced-motion: reduce`.

### 4. Agent Characters & Avatar Studio
- **Files (all in `apps/desktop/src/`):** `assets/bible-strong/*.avatar.json` (the ten characters), `components/ui/bible-strong-avatar.tsx` (renderer, on `@bible-strong/avatar-core`), `components/ui/grokbot-avatar-model.ts` (format and defaults), `components/ui/grokbot-avatar-studio.tsx` & `.css` (picker in **Agent Settings → Name & color** and **General → Avatar**), `components/ui/agent-orb.tsx`, `store/portal-agent-avatar*.ts`.
- **Behavior:** each agent gets its own character and colour. A character moves on hover, focus, selection or while its agent works, then turns to face front and rests. While the window is in front, resting characters also take turns moving for about two seconds, one at a time (`components/ui/avatar-idle-life.ts`). They move even when macOS Reduce Motion is on: that setting is on for this Mac, and obeying it had switched every character off.
- **Two small package patches** live in `patches/@bible-strong__avatar-*.patch`.
- **Storage:** saved per agent in localStorage and synced between machines through `BotMeta.shape`; older `grokbot:<shape>:…` values still load.

### 5. Conflict-Safe Custom-Branch Updater
- **Automatic updates:** `apps/desktop/src/store/auto-update.ts` checks hourly and installs the newest `origin/main` only when you have been away 5 minutes, no agent is working and the checkout has no uncommitted changes, at most every 12 hours. Switch it in **Settings → About → Update automatically**.
- **Failure logs:** `apps/desktop/electron/update-failure-log.ts` and `src/app/update-failure-handoff.tsx`. Every failed update saves a log; the error screens offer **Open log** and **Copy for an agent**.
- **Files:**
  - `hermes_cli/update_customizations.py` — in-memory `git merge-tree` rehearsal, per-file local vs upstream commit attribution, atomic JSON + Markdown conflict logs (`~/.hermes/logs/update_conflicts/latest-conflict.md` and timestamped files).
  - `hermes_cli/update_cmd.py` — calls `_preflight_custom_branch_merge()` before any autostash or checkout mutation when `updates.parked_branch_strategy: "update_in_place"` is configured in `~/.hermes/config.yaml`.
  - `scripts/my-hermes-update.sh` — dry-run rehearsal (`--check`) or full update + `Hermes.app` sync (`--backup` pushes `perf/my-hermes-build` to `fork`).
  - `scripts/build-my-hermes-app.sh` — one-command rebuild, Electron pack, gateway restart, and install to `~/Applications/Hermes.app`. Hermes stays open until the final swap.

---

## How to Update Safely (`hermes update`)

Because `~/.hermes/config.yaml` has `updates.parked_branch_strategy: "update_in_place"`, **you can just run `hermes update` normally**:

```bash
# Option A: Preview whether upstream origin/main merges cleanly first (zero changes)
~/.hermes/hermes-agent/scripts/my-hermes-update.sh --check

# Option B: Run normal Hermes update (rehearses merge first, preserves custom branch)
hermes update

# Option C: Run full update + ensure Hermes.app is packed & synced (+ optional fork backup)
~/.hermes/hermes-agent/scripts/my-hermes-update.sh --backup
```

### What Happens Automatically
1. **No conflicts:** `hermes update` leaves a rollback tag (`pre-update-<stamp>`), merges (never rebases) `origin/main` **into** `perf/my-hermes-build` (never switching you off your branch), updates Python/Node dependencies, rebuilds `apps/desktop/release/mac-arm64/Hermes.app`, and refreshes `~/Applications/Hermes.app`.
2. **If conflicts exist:** `hermes update` **stops BEFORE touching a single file** on your branch, leaves your checkout 100% untouched, prints the conflicting paths, and writes detailed logs to:
   - **`~/.hermes/logs/update_conflicts/latest-conflict.md`** (human & agent-readable with local vs upstream commits per file)
   - **`~/.hermes/logs/update_conflicts/latest-conflict.json`** (machine-readable)
   - Timestamped archive copies in `~/.hermes/logs/update_conflicts/custom-branch-merge-*.{md,json}`

### How to Resolve Conflicts with an Agent
If an update stops due to conflicts, start an agent session and tell it:

> "Read `~/.hermes/hermes-agent/MY_HERMES_BUILD.md` and `~/.hermes/logs/update_conflicts/latest-conflict.md`. Merge `origin/main` into `perf/my-hermes-build`, resolve the conflicts while keeping my performance, redesign, and agent character customizations, run tests, and rebuild my app with `scripts/build-my-hermes-app.sh --launch`."

If anything ever goes wrong after a merge, roll back instantly to the pre-update tag:
```bash
git -C ~/.hermes/hermes-agent tag -l "pre-update-*" | tail -n 5
git -C ~/.hermes/hermes-agent reset --hard <pre-update-tag>
```

---

## How to Edit, Test, and Rebuild Your App

### 1. Toolchain Setup (Required!)
Default system `node` may be v24; `apps/desktop` requires **Node >= 26**. Always prepend:
```bash
export PATH="$HOME/.hermes/tools/node-26.15.1-darwin-arm64/bin:$HOME/.hermes/tools/pnpm-12.15.0-darwin-arm64/bin:$PATH"
unset ELECTRON_RUN_AS_NODE
```

### 2. Live Dev Mode (with Vite HMR + Renderer CDP on port 9222)
```bash
cd ~/.hermes/hermes-agent/apps/desktop
node scripts/bundle-electron-main.mjs --dev
./node_modules/.bin/vite --host 127.0.0.1 --port 5174 --strictPort &
XCURSOR_SIZE=24 HERMES_DESKTOP_DEV_SERVER=http://127.0.0.1:5174 ./node_modules/.bin/electron .
```

### 3. Focused Verification Commands
```bash
# Desktop unit tests (avatars, working animation, sidebar, reload/theme)
cd ~/.hermes/hermes-agent/apps/desktop
./node_modules/.bin/vitest run \
  src/components/ui/grokbot-avatar.test.tsx \
  src/components/ui/bible-strong-avatar.test.tsx \
  src/store/auto-update.test.ts \
  src/store/portal-agent-avatar.test.tsx \
  src/store/portal-agent-avatar-sync.test.ts \
  src/app/agent-settings/pet-avatar-row.test.tsx \
  src/app/chat/composer/status-stack/working-row.test.tsx \
  src/components/assistant-ui/thread/status.test.tsx \
  src/app/chat/sidebar/portal/portal-agent-groups.test.tsx \
  src/app/chat/sidebar/portal/portal-pinned-agent-tiles.test.tsx \
  src/themes/context.test.tsx

# Lint changed TypeScript files
pnpm exec oxlint src/components/ui/grokbot-avatar*.ts* src/components/ui/agent-orb*.tsx

# Custom-branch updater Python tests
cd ~/.hermes/hermes-agent
.venv/bin/pytest tests/hermes_cli/test_update_customizations.py -v

# Design-token audit
python3 scripts/check_desktop_design_tokens.py
```

### 4. Rebuild & Reinstall Your Custom `Hermes.app`
After committing edits on `perf/my-hermes-build`:
```bash
~/.hermes/hermes-agent/scripts/build-my-hermes-app.sh --launch
```
This runs `pnpm run pack`, updates `apps/desktop/release/mac-arm64/Hermes.app`, atomically installs to `~/Applications/Hermes.app`, records ownership for `hermes update`, and launches the app.

---

## Upstream Conflict Risk Map (For Future Agents)

| Risk | Files | Notes |
|---|---|---|
| **Zero (personal-only files)** | `MY_HERMES_BUILD.md`, `scripts/my-hermes-update.sh`, `scripts/build-my-hermes-app.sh`, `apps/desktop/src/components/ui/grokbot-avatar*`, `apps/desktop/src/app/chat/composer/status-stack/working-row.*`, `apps/desktop/src/app/redesign/grokball-overrides.css`, `sidebar-parity.css`, `sidebar-list.css`, `conversation-parity.css`, `portal-rail.*`, `apps/desktop/src/app/shell/portal-titlebar.tsx`, `portal-pinned-agent-tiles.*`, `portal-agent-drag.*`, `hermes_cli/update_customizations.py` | Safe to expand here without creating upstream merge conflicts. Colours and sizes go in `tokens/theme.css`; put other styles in `grokball-overrides.css` / `sidebar-parity.css` / `conversation-parity.css`. |
| **Low–Medium** | `apps/desktop/src/components/ui/agent-orb.tsx`, `apps/desktop/src/store/portal-agent-avatar*.ts`, `apps/desktop/src/app/agent-settings/settings-general.tsx`, `overview-sheets.tsx`, `apps/desktop/index.html`, `apps/desktop/src/themes/context.tsx`, `apps/desktop/src/components/ui/pixel-icon.tsx` | Keep diffs small and localized around the clear hooks. |
| **High (shared upstream hotspots)** | `apps/desktop/electron/main.ts`, `apps/desktop/electron/local-gateway.ts`, `hermes_cli/update_cmd.py`, `apps/desktop/src/app/chat/sidebar/portal/portal-agent-groups.tsx`, `apps/desktop/src/app/redesign/overview-pane.tsx`, `apps/desktop/src/components/assistant-ui/thread/status.tsx` | When `hermes update` flags these in `latest-conflict.md`, inspect both local and upstream commit summaries in the conflict log before merging. |
