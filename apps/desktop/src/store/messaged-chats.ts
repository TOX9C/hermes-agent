import { ownerLookupSessionRows, sessionMatchesStoredId, sessionOwnerRouteFromRow } from './session'
import { isSessionRemovalPending } from './session-removal'
import { $botChatScopes, $sessionTiles, openSessionTile } from './session-states'
import { $portalShell } from './shell-variant'

// Chats the user sent a message in from this window, by stored and runtime id (a new chat's first
// send can name only its runtime). Memory only: a tab kept because of it persists as a tile.
const messaged = new Set<string>()

export function noteChatMessaged(...ids: (null | string | undefined)[]): void {
  for (const id of ids) {
    if (id) {
      messaged.add(id)
    }
  }
}

/** The user closed the chat: opening another must not bring its tab back. */
export function forgetMessagedChat(...ids: (null | string | undefined)[]): void {
  for (const id of ids) {
    if (id) {
      messaged.delete(id)
    }
  }
}

/**
 * Another chat, or a new one, took the main tab. A chat the user wrote in keeps a tab of its own beside it
 * instead of leaving the strip. Call after the new selection lands: a tile never opens for the
 * chat main still holds. The tab keeps the chat's bot scope or its listed owner, so it reaches the same backend.
 */
export function keepMessagedChatTab(storedSessionId: null | string, runtimeId: null | string, nextId: null | string): void {
  if (!storedSessionId || storedSessionId === nextId || !$portalShell.get() || isSessionRemovalPending(storedSessionId)) {
    return
  }

  // Already moved to a tab or split of its own: leave it where the user put it.
  if ($sessionTiles.get().some(tile => tile.storedSessionId === storedSessionId)) {
    return
  }

  if (messaged.has(storedSessionId) || (runtimeId && messaged.has(runtimeId))) {
    noteChatMessaged(storedSessionId)
    const row = ownerLookupSessionRows().find(session => sessionMatchesStoredId(session, storedSessionId))

    openSessionTile(
      storedSessionId,
      'center',
      'workspace',
      undefined,
      $botChatScopes.get()[storedSessionId] ?? { ownerRoute: sessionOwnerRouteFromRow(row), workspaceMode: 'sessions' }
    )
  }
}
