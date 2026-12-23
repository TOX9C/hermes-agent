import type { ChatMessage } from '@/lib/chat-messages'

/** One bounded page of older history, shown instead of the live tail. */
export interface HistoryPage {
  messages: ChatMessage[]
  olderAvailable: boolean
  newerAvailable: boolean
  /** Display rows before this page's first row; how two pages prove they touch. */
  offset: number
  /** Exclusive end display-row offset covered by this window (wire rows, not folded ChatMessages). */
  endOffset: number
  /**
   * Durable id of this window's last display row. A forward offset read starts
   * on it to prove it continues this window (see revealNewer).
   */
  boundaryRowId?: number
}

/** Chats whose open history page is kept, newest last. Pages are bounded, but not small. */
const REMEMBERED_PAGES = 8
const rememberedPages = new Map<string, HistoryPage>()

/**
 * Keep the page a chat shows, or forget it on null. The list saves its reading
 * position against the rows on screen, so a chat reopened on its live tail
 * instead of this page would apply that position to different messages.
 */
export function rememberHistoryPage(key: string | null, page: HistoryPage | null): void {
  if (!key) {
    return
  }

  rememberedPages.delete(key)

  if (!page) {
    return
  }

  rememberedPages.set(key, page)

  for (const oldest of rememberedPages.keys()) {
    if (rememberedPages.size <= REMEMBERED_PAGES) {
      break
    }

    rememberedPages.delete(oldest)
  }
}

export function recallHistoryPage(key: string | null): HistoryPage | null {
  return (key && rememberedPages.get(key)) || null
}

export function clearHistoryPages(): void {
  rememberedPages.clear()
}
