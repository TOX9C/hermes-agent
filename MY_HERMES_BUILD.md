# My Custom Hermes Build (`perf/my-hermes-build`)

> **For future agents and maintainers:** Read this file first before editing, building, or updating this repository.
> This branch bundles personal **performance optimizations**, the **Portal / Grokball desktop redesign**, **animated Grokbot avatars + Avatar Studio**, and a **conflict-safe custom-branch updater** into a single self-owned macOS desktop app.

---

## Quick Facts

| Item | Value |
|---|---|
| **Repository** | `/Users/apollo/.hermes/hermes-agent` |
| **Custom branch** | `perf/my-hermes-build` |
| **Upstream remote** | `origin` (`https://github.com/NousResearch/hermes-agent.git`, branch `main`) |
| **Personal fork remote** | `fork` (`https://github.com/TOX9C/hermes-agent.git`) |
| **Packaged macOS app** | `/Users/apollo/.hermes/hermes-agent/apps/desktop/release/mac-arm64/Hermes.app` |
| **Installed macOS app** | `~/Applications/Hermes.app` (synced automatically by `scripts/build-my-hermes-app.sh` and `hermes update`) |
| **Updater strategy** | `updates.parked_branch_strategy: "update_in_place"` in `~/.hermes/config.yaml` |
| **Conflict logs** | `~/.hermes/logs/update_conflicts/latest-conflict.md` (plus timestamped `.md` & `.json`) |
| **Node / pnpm toolchain** | `/Users/apollo/.hermes/tools/node-26.15.1-darwin-arm64/bin` & `/Users/apollo/.hermes/tools/pnpm-12.15.0-darwin-arm64/bin` |
| **Python test venv** | `/Users/apollo/.hermes/hermes-agent/.venv/bin/python` |

---

## What Is Customized on This Branch

### 1. Performance Suite (Electron Main, Gateway, Agent Core, Lazy Locales)
- **Commits:** `ca7f7e514c`, `f24c55d1b6`
- **Electron main & IPC:** faster startup, async `fs.promises.mkdir` in `apps/desktop/electron/fs-ipc.ts`, streamlined `local-gateway.ts`, `main.ts`, `default-plugins-preflight.ts`, `managed-connection-update-gate.ts`, `managed-ssh-update.ts`, `ssh-utils.ts`, and `preview-signins-ipc.ts`.
- **Renderer bundle splits:** non-English locale copy split into lazy `*-locales.ts` chunks across agent settings and UI views.
- **Agent / Gateway core:** optimized `agent/anthropic_credentials.py`, `agent/conversation_compression.py`, `agent/model_metadata.py`, `agent/models_dev.py`, `agent/status_constants.py`, and `agent/turn_context.py`.

### 2. Portal / Grokball Desktop UI Redesign
- **Calm monochrome dark & light themes:** layered primarily through dedicated stylesheets in `apps/desktop/src/app/redesign/`:
  - `grokball-overrides.css` — shell palette (`#111111` dark / `#ffffff` light), sidebar hierarchy, overview pane, monochrome toast & segmented control polish, settings home pill CTA, emerald `Ready` dot.
  - `sidebar-parity.css` & `sidebar-list.css` — Grokbot-style roster rhythm, centered pinned agent tiles, calm search input, drag-to-pin/reorder.
  - `conversation-parity.css` — message bubbles, nested recessed composer task tray, dark/light `.tooltip-bubble`, and 5-beat agent-working animation.
  - `portal-rail.tsx` / `portal-rail.css` & `apps/desktop/src/app/shell/portal-titlebar.tsx` — left icon rail and unified top titlebar (`Settings` tab label, open chat tabs with agent avatars, history back/forward).
- **Pinned agents stay duplicated:** pinned agents appear in both the top pinned shelf (`portal-pinned-agent-tiles.tsx`) and their regular lower groups (`portal-agent-groups.tsx`).
- **Smooth vector icons everywhere:** pixel icon swap removed in `apps/desktop/src/components/ui/pixel-icon.tsx`, `apps/desktop/src/components/ui/codicon.tsx`, and `apps/desktop/src/lib/icons.ts` — all legacy icon names render smooth Tabler vectors.
- **Clean cold-boot / reload transition:**
  - Single themed wing boot shell in `apps/desktop/index.html` with unlayered `border: 0 none; outline: none` reset (prevents Electron 44 incremental style-recalc white outlines) and explicit `px` dimensions.
  - `apps/desktop/src/themes/context.tsx` persists Portal's `#111111` / `#ffffff` boot background instead of the old blue-ish `#090917`.
  - `apps/desktop/src/components/gateway-connecting-overlay.tsx` & `apps/desktop/src/main.tsx` keep one centered loading surface until React commits cleanly.
- **Page spacing & polish fixes:** consistent bordered refresh button in `apps/desktop/src/app/inbox/index.tsx`, wider table spacing in `apps/desktop/src/app/library/library.css`, deduplicated color swatches in `Name & color`.

### 3. 5-Beat Agent-Working Liquid Morph Animation
- **Files:** `apps/desktop/src/app/chat/composer/status-stack/working-row.tsx`, `working-row.test.tsx`, `index.tsx`, `apps/desktop/src/components/assistant-ui/thread/status.tsx`, and `apps/desktop/src/app/redesign/conversation-parity.css`.
- **Behavior:** nested inside the recessed composer tray above the composer card. The active agent's avatar rises in, splits into 3 accent-colored wave dots, merges back into the living avatar, and cross-fades the shimmering activity label. Automatically respects `prefers-reduced-motion: reduce`.

### 4. Procedural Animated Grokbot Avatars & Avatar Studio
- **Files:**
  - `apps/desktop/src/components/ui/grokbot-avatar-model.ts` — 12 free-floating silhouettes (`drop`, `squircle`, `cloud`, `circle`, `hexagon`, `clover`, `dome`, `spark`, `cat`, `bean`, `diamond`, `ghost`), 8 eye expressions (`calm`, `happy`, `curious`, `playful`, `focused`, `sleepy`, `surprised`, `cute`), 12 vibrant colors, pseudo-3D sphere-projected eye math, and standalone SVG/PNG export.
  - `apps/desktop/src/components/ui/grokbot-avatar.tsx` & `.css` — transparent SVG `<mask>` cut-out eyes, camera-anchored 2.5D specular glow, shared 30fps `IntersectionObserver`-gated animation clock (pauses when hidden or reduced-motion), independent per-agent blink/glance phases, and `idle` vs `working` choreography.
  - `apps/desktop/src/components/ui/grokbot-avatar-studio.tsx` & `.css` — interactive creator inside **Agent Settings → Name & color** and **General → Avatar** with clickable poke preview, `Idle / Working` toggle, `Randomize`, `Glow On/Off`, `Save PNG` (512×512), and `Apply to all agents` (preserves custom uploaded photos).
  - `apps/desktop/src/components/ui/agent-orb.tsx` & `.css`, `apps/desktop/src/store/portal-agent-avatar.ts`, `apps/desktop/src/store/portal-agent-avatar-sync.ts`, `apps/desktop/src/app/agent-settings/settings-general.tsx`, `apps/desktop/src/app/agent-settings/overview-sheets.tsx`, `apps/desktop/src/app/chat/sidebar/simplified-bot-chat-row.tsx`.
- **Storage & sync format:** `grokbot:<shape>:<expression>:<hex>[:flat]` stored in localStorage and synced cross-machine via `BotMeta.shape`.

### 5. Conflict-Safe Custom-Branch Updater
- **Files:**
  - `hermes_cli/update_customizations.py` — in-memory `git merge-tree` rehearsal, per-file local vs upstream commit attribution, atomic JSON + Markdown conflict logs (`~/.hermes/logs/update_conflicts/latest-conflict.md` and timestamped files).
  - `hermes_cli/update_cmd.py` — calls `_preflight_custom_branch_merge()` before any autostash or checkout mutation when `updates.parked_branch_strategy: "update_in_place"` is configured in `~/.hermes/config.yaml`.
  - `scripts/my-hermes-update.sh` — dry-run rehearsal (`--check`) or full update + `Hermes.app` sync (`--backup` pushes `perf/my-hermes-build` to `fork`).
  - `scripts/build-my-hermes-app.sh` — one-command rebuild, Electron pack, and install to `~/Applications/Hermes.app`.

---

## How to Update Safely (`hermes update`)

Because `~/.hermes/config.yaml` has `updates.parked_branch_strategy: "update_in_place"`, **you can just run `hermes update` normally**:

```bash
# Option A: Preview whether upstream origin/main merges cleanly first (zero changes)
/Users/apollo/.hermes/hermes-agent/scripts/my-hermes-update.sh --check

# Option B: Run normal Hermes update (rehearses merge first, preserves custom branch)
hermes update

# Option C: Run full update + ensure Hermes.app is packed & synced (+ optional fork backup)
/Users/apollo/.hermes/hermes-agent/scripts/my-hermes-update.sh --backup
```

### What Happens Automatically
1. **No conflicts:** `hermes update` leaves a rollback tag (`pre-update-<stamp>`), merges `origin/main` **into** `perf/my-hermes-build` (never switching you off your branch), updates Python/Node dependencies, rebuilds `apps/desktop/release/mac-arm64/Hermes.app`, and refreshes `~/Applications/Hermes.app`.
2. **If conflicts exist:** `hermes update` **stops BEFORE touching a single file** on your branch, leaves your checkout 100% untouched, prints the conflicting paths, and writes detailed logs to:
   - **`~/.hermes/logs/update_conflicts/latest-conflict.md`** (human & agent-readable with local vs upstream commits per file)
   - **`~/.hermes/logs/update_conflicts/latest-conflict.json`** (machine-readable)
   - Timestamped archive copies in `~/.hermes/logs/update_conflicts/custom-branch-merge-*.{md,json}`

### How to Resolve Conflicts with an Agent
If an update stops due to conflicts, start an agent session and tell it:

> "Read `/Users/apollo/.hermes/hermes-agent/MY_HERMES_BUILD.md` and `~/.hermes/logs/update_conflicts/latest-conflict.md`. Merge `origin/main` into `perf/my-hermes-build`, resolve the conflicts while keeping my performance, redesign, and Grokbot avatar customizations, run tests, and rebuild my app with `scripts/build-my-hermes-app.sh --launch`."

If anything ever goes wrong after a merge, roll back instantly to the pre-update tag:
```bash
git -C /Users/apollo/.hermes/hermes-agent tag -l "pre-update-*" | tail -n 5
git -C /Users/apollo/.hermes/hermes-agent reset --hard <pre-update-tag>
```

---

## How to Edit, Test, and Rebuild Your App

### 1. Toolchain Setup (Required!)
Default system `node` may be v24; `apps/desktop` requires **Node >= 26**. Always prepend:
```bash
export PATH="/Users/apollo/.hermes/tools/node-26.15.1-darwin-arm64/bin:/Users/apollo/.hermes/tools/pnpm-12.15.0-darwin-arm64/bin:$PATH"
unset ELECTRON_RUN_AS_NODE
```

### 2. Live Dev Mode (with Vite HMR + Renderer CDP on port 9222)
```bash
cd /Users/apollo/.hermes/hermes-agent/apps/desktop
node scripts/bundle-electron-main.mjs --dev
./node_modules/.bin/vite --host 127.0.0.1 --port 5174 --strictPort &
XCURSOR_SIZE=24 HERMES_DESKTOP_DEV_SERVER=http://127.0.0.1:5174 ./node_modules/.bin/electron .
```

### 3. Focused Verification Commands
```bash
# Desktop unit tests (avatars, working animation, sidebar, reload/theme)
cd /Users/apollo/.hermes/hermes-agent/apps/desktop
./node_modules/.bin/vitest run \
  src/components/ui/grokbot-avatar.test.tsx \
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
cd /Users/apollo/.hermes/hermes-agent
.venv/bin/pytest tests/hermes_cli/test_update_customizations.py -v

# Design-token audit
python3 scripts/check_desktop_design_tokens.py
```

### 4. Rebuild & Reinstall Your Custom `Hermes.app`
After committing edits on `perf/my-hermes-build`:
```bash
/Users/apollo/.hermes/hermes-agent/scripts/build-my-hermes-app.sh --launch
```
This runs `pnpm run pack`, updates `apps/desktop/release/mac-arm64/Hermes.app`, atomically installs to `~/Applications/Hermes.app`, records ownership for `hermes update`, and launches the app.

---

## Upstream Conflict Risk Map (For Future Agents)

| Risk | Files | Notes |
|---|---|---|
| **Zero (personal-only files)** | `MY_HERMES_BUILD.md`, `scripts/my-hermes-update.sh`, `scripts/build-my-hermes-app.sh`, `apps/desktop/src/components/ui/grokbot-avatar*`, `apps/desktop/src/app/chat/composer/status-stack/working-row.*`, `apps/desktop/src/app/redesign/grokball-overrides.css`, `sidebar-parity.css`, `sidebar-list.css`, `conversation-parity.css`, `portal-rail.*`, `apps/desktop/src/app/shell/portal-titlebar.tsx`, `portal-pinned-agent-tiles.*`, `portal-agent-drag.*`, `hermes_cli/update_customizations.py` | Safe to expand here without creating upstream merge conflicts. Prefer adding new styles to `grokball-overrides.css` / `sidebar-parity.css` / `conversation-parity.css`. |
| **Low–Medium** | `apps/desktop/src/components/ui/agent-orb.tsx`, `apps/desktop/src/store/portal-agent-avatar*.ts`, `apps/desktop/src/app/agent-settings/settings-general.tsx`, `overview-sheets.tsx`, `apps/desktop/index.html`, `apps/desktop/src/themes/context.tsx`, `apps/desktop/src/components/ui/pixel-icon.tsx` | Keep diffs small and localized around the clear hooks. |
| **High (shared upstream hotspots)** | `apps/desktop/electron/main.ts`, `apps/desktop/electron/local-gateway.ts`, `hermes_cli/update_cmd.py`, `apps/desktop/src/app/chat/sidebar/portal/portal-agent-groups.tsx`, `apps/desktop/src/app/redesign/overview-pane.tsx`, `apps/desktop/src/components/assistant-ui/thread/status.tsx` | When `hermes update` flags these in `latest-conflict.md`, inspect both local and upstream commit summaries in the conflict log before merging. |
