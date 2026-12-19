// The titlebar band each app window's native chrome is laid out for. The
// renderer draws the band (src/app/shell/titlebar.ts, same numbers); main
// places the macOS traffic lights and sizes the macOS overlay band, while
// Windows/Linux/WSLg draw their own 34px caption cluster in the renderer
// (src/app/shell/window-controls.tsx). The shell choice comes from the machine's
// shared UI preferences (ui-preferences.ts) — read at window creation so the
// first paint is right, and re-applied when the choice changes.

import { PORTAL_SHELL_RELEASE_ENABLED } from '../../shared/src/portal-shell-flag'

/** Shared-preferences key of the redesign opt-out (src/store/shell-variant.ts). */
export const SHELL_CHOICE_KEY = 'hermes.desktop.agentShell.v1'
/** Classic: Electron's compact band. */
export const CLASSIC_TITLEBAR_HEIGHT = 34
/** Redesign: the 44px portal titlebar (`--portal-titlebar-height`, src/app/redesign/portal-rail.css)
 *  holding the sidebar toggle, back/forward and tabs. */
export const PORTAL_TITLEBAR_HEIGHT = 44
/** Native traffic-light cluster height on macOS. */
export const MACOS_TRAFFIC_LIGHTS_HEIGHT = 14

/** Windows that render the app shell follow the shell choice; the popped-out
 *  Browser keeps the classic layout in every mode (as the renderer does). */
export type WindowChromeKind = 'browser' | 'chat'

/** The redesign is on unless the release kill switch is off or the user rolled it back
 *  (`'false'`), matching the renderer's `$portalPreferred`. */
export function portalShellPreferred(
  values: Readonly<Record<string, string>> | null | undefined,
  enabled: boolean = PORTAL_SHELL_RELEASE_ENABLED
): boolean {
  return enabled && values?.[SHELL_CHOICE_KEY] !== 'false'
}
export function windowTitlebarHeight({ kind, portal }: { kind: WindowChromeKind; portal: boolean }): number {
  return portal && kind === 'chat' ? PORTAL_TITLEBAR_HEIGHT : CLASSIC_TITLEBAR_HEIGHT
}

/** Traffic lights vertically centred on the band's centre line, and 11px in
 *  from the window edge (the portal titlebar starts its controls at
 *  `--window-native-start`, past the 58px cluster plus a gap).
 *
 *  The band is drawn in CSS px, which page zoom scales, while the traffic
 *  lights sit in window DIPs, which it does not: at zoom z the band's centre
 *  line is at `height / 2 * z` DIPs, so the lights move down with it. */
export function windowButtonPosition(titlebarHeight: number, zoomFactor: number = 1): { x: number; y: number } {
  const zoom = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1

  return {
    x: titlebarHeight === PORTAL_TITLEBAR_HEIGHT ? 11 : 12,
    y: Math.round((titlebarHeight * zoom - MACOS_TRAFFIC_LIGHTS_HEIGHT) / 2)
  }
}
