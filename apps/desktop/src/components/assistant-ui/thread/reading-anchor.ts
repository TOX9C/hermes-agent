import type { ReadingAnchor, ThreadScrollState } from '@/store/thread-scroll'

// A bottom distance survives prepends but not work finishing BELOW the reader.
// Use a stored reply (not a sticky prompt or a transient renderer id).
// Search normal-flow outer groups, not pointer hits (the wheel shield can
// intercept them) or the geometry of virtualized offscreen descendants.
const REPLY = '[data-role="assistant"][data-reply-row-id]'

/** *page* marks a reply read on a history page, which the live tail may not hold. */
export function captureReadingAnchor(viewport: HTMLElement, page = false): ReadingAnchor | undefined {
  const { top, bottom } = viewport.getBoundingClientRect()
  const groups = Array.from(viewport.firstElementChild?.children ?? []).filter(
    child => child.getAttribute('data-slot') === 'aui_message-group'
  )
  let start = 0
  let end = groups.length

  while (start < end) {
    const mid = (start + end) >>> 1
    if (groups[mid]!.getBoundingClientRect().bottom <= top) {
      start = mid + 1
    } else {
      end = mid
    }
  }

  for (let index = start; index < groups.length; index++) {
    const group = groups[index]!
    if (group.getBoundingClientRect().top >= bottom) {
      break
    }
    for (const reply of group.querySelectorAll(REPLY)) {
      const rect = reply.getBoundingClientRect()
      const rowId = Number(reply.getAttribute('data-reply-row-id'))
      if (rect.height && rect.bottom > top && rect.top < bottom && Number.isSafeInteger(rowId)) {
        const y = rect.top - top

        return page ? { page, rowId, y } : { rowId, y }
      }
    }
  }
}

/** Whether *state* names a stored reply that is not mounted, so its place is still unknown. */
export function savedReplyMissing(viewport: HTMLElement, state: ThreadScrollState): boolean {
  const rowId = state.kind === 'offset' ? state.anchor?.rowId : undefined

  return Number.isSafeInteger(rowId) && !viewport.querySelector(`${REPLY}[data-reply-row-id="${rowId}"]`)
}

export function readingAnchorTop(viewport: HTMLElement, state: ThreadScrollState): number | undefined {
  const anchor = state.kind === 'offset' && state.anchor

  // Positions are read from local storage. Never interpolate an unchecked selector.
  if (!anchor || !Number.isSafeInteger(anchor.rowId) || !Number.isFinite(anchor.y)) {
    return undefined
  }

  const reply = viewport.querySelector(`${REPLY}[data-reply-row-id="${anchor.rowId}"]`)
  const rect = reply?.getBoundingClientRect()

  if (rect?.height) {
    return viewport.scrollTop + rect.top - viewport.getBoundingClientRect().top - anchor.y
  }
}

/** Whether *state* sits deeper than the mounted rows reach, with no mounted reply to place it by. */
export function savedOffsetOutOfReach(
  viewport: HTMLElement,
  state: ThreadScrollState,
  { clientHeight, scrollHeight }: { clientHeight: number; scrollHeight: number }
): boolean {
  return (
    state.kind === 'offset' &&
    state.fromBottom > Math.max(0, scrollHeight - clientHeight) &&
    readingAnchorTop(viewport, state) === undefined
  )
}
