/**
 * The Portal tab rule, for the one tab that is not a tile: MAIN, which the route drives.
 *
 * A chat gets a tab of its own and keeps it until the user closes it. Opening a chat therefore never
 * replaces one that is already open: it fills MAIN only while MAIN is a blank new chat.
 */
import { supportsBrowserDraftUrl } from '@/lib/browser-session-url'

import { freshDraftScope, sessionDraftIsEmpty } from './composer'
import {
  $activeSessionId,
  $selectedStoredSessionId,
  $sessions,
  lineageAliases,
  ownerLookupSessionRows,
  sessionMatchesStoredId,
  sessionOwnerRouteFromRow
} from './session'
import { isSessionRemovalPending } from './session-removal'
import { $botChatScopes, $sessionStates, $sessionTiles, openSessionTile } from './session-states'
import { $portalShell } from './shell-variant'

/** Whether opening a chat adds a tab. A Webapp tab is the exception: its address bar names the main
 *  chat, so a plain click there is navigation (HADESK-647). */
export const opensChatsAsTabs = (): boolean => $portalShell.get() && !supportsBrowserDraftUrl()

/** A chat created for a new tab that was never used: known to hold no messages, nothing typed, not
 *  listed. Unknown state (still loading, failed) is not empty, and an agent's own chat is never a draft. */
function isUnusedDraft(storedSessionId: string, runtimeId: null | string): boolean {
  const state = runtimeId ? $sessionStates.get()[runtimeId] : undefined

  return (
    state?.messages.length === 0 &&
    !state.busy &&
    !$botChatScopes.get()[storedSessionId] &&
    !$sessions.get().some(session => sessionMatchesStoredId(session, storedSessionId)) &&
    sessionDraftIsEmpty('main', storedSessionId)
  )
}

/** MAIN holds nothing the user would miss: no chat, or an unused one, and nothing typed. */
export function mainChatIsBlank(): boolean {
  const selected = $selectedStoredSessionId.get()
  const active = $activeSessionId.get()

  return selected ? isUnusedDraft(selected, active) : !active && sessionDraftIsEmpty('main', freshDraftScope())
}

/** The chat whose tab is being closed: the one departure from MAIN that must not leave a tab. */
let closingChat: null | string = null

export function markMainChatClosing(storedSessionId: null | string): void {
  closingChat = storedSessionId
}

/**
 * Another chat, or a new one, took MAIN by a route change (Back, a link, a new chat). The chat that was
 * there keeps a tab beside it. Call after the new selection lands: a tile never opens for the chat MAIN
 * still holds. The tab keeps the chat's bot scope or its listed owner, so it reaches the same backend.
 */
export function keepLeavingChatTab(storedSessionId: null | string, runtimeId: null | string, nextId: null | string): void {
  const closing = closingChat
  closingChat = null

  if (!storedSessionId || storedSessionId === closing || !$portalShell.get() || isSessionRemovalPending(storedSessionId)) {
    return
  }

  // The same conversation under its next id (compression), or one with a tab of its own already.
  const aliases = lineageAliases(storedSessionId, $sessions.get())

  if (
    (nextId && aliases.includes(nextId)) ||
    $sessionTiles.get().some(tile => aliases.includes(tile.storedSessionId)) ||
    isUnusedDraft(storedSessionId, runtimeId)
  ) {
    return
  }

  const row = ownerLookupSessionRows().find(session => sessionMatchesStoredId(session, storedSessionId))

  openSessionTile(
    storedSessionId,
    'center',
    'workspace',
    undefined,
    $botChatScopes.get()[storedSessionId] ?? { ownerRoute: sessionOwnerRouteFromRow(row), workspaceMode: 'sessions' }
  )
}
