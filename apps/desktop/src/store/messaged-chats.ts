import { Codecs, persistentAtom } from '@/lib/persisted'

import { ownerLookupSessionRows, sessionMatchesStoredId, sessionOwnerRouteFromRow } from './session'
import { isSessionRemovalPending } from './session-removal'
import { $botChatScopes, $sessionTiles, openSessionTile } from './session-states'
import { $portalShell } from './shell-variant'

/** Newest last. Old chats fall off, so one merely looked at again does not grow a tab. */
const MESSAGED_LIMIT = 20

// Chats the user sent a message in, by stored and runtime id (a new chat's first send can name only
// its runtime). Persisted: after a restart the main chat is restored without a tile of its own, and
// opening another chat must still keep its tab.
const $messaged = persistentAtom<string[]>('hermes.desktop.messagedChats', [], Codecs.stringArray)

const present = (ids: (null | string | undefined)[]) => ids.filter((id): id is string => Boolean(id))

export function noteChatMessaged(...ids: (null | string | undefined)[]): void {
  const added = present(ids)

  if (added.length) {
    $messaged.set([...$messaged.get().filter(id => !added.includes(id)), ...new Set(added)].slice(-MESSAGED_LIMIT))
  }
}

/** The user closed the chat: opening another must not bring its tab back. */
export function forgetMessagedChat(...ids: (null | string | undefined)[]): void {
  const removed = present(ids)
  const kept = $messaged.get().filter(id => !removed.includes(id))

  if (kept.length !== $messaged.get().length) {
    $messaged.set(kept)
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

  const messaged = $messaged.get()

  if (messaged.includes(storedSessionId) || (runtimeId && messaged.includes(runtimeId))) {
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
