import { type RefObject, useLayoutEffect } from 'react'

import { type ThreadScrollState, threadScrollTargetTop } from '@/store/thread-scroll'

import { readingAnchorTop } from './reading-anchor'

/** Content kept above the restored screen, as a share of its height, so the
 *  "Show earlier" button and the next prepend both stay off screen. */
const COVER_MARGIN = 0.25

/** Each uncovered commit mounts this many times more, so a deep reading
 *  position is reached in a few commits and a light tail stays light. */
const COVER_GROWTH = 4

/** Whether the mounted rows fill the screen *target* restores, with room above. */
export function coversRestoredScreen(viewport: HTMLElement, target: ThreadScrollState): boolean {
  const { clientHeight, scrollHeight } = viewport

  if (clientHeight === 0) {
    return true
  }

  const anchorTop = readingAnchorTop(viewport, target)

  // Unmeasured rows above the saved reply report a placeholder height, so its
  // distance from the bottom cannot say whether the reply itself is mounted.
  if (anchorTop === undefined && target.kind === 'offset' && target.anchor) {
    return false
  }

  return (anchorTop ?? threadScrollTargetTop(target, { clientHeight, scrollHeight })) >= clientHeight * COVER_MARGIN
}

interface RestoringLoad {
  loadSettledRef: RefObject<boolean>
  loadTargetRef: RefObject<ThreadScrollState>
  paneVisible: boolean
  scrollRef: RefObject<HTMLElement | null>
  sessionKey: string | null | undefined
}

interface MountedRows {
  hiddenCount: number
  paneBudget: number
  renderBudget: number
  setRenderBudget: (update: (budget: number) => number) => void
}

/**
 * Finish the first screen of a restore before the browser paints it. The first
 * commit mounts a few turns to stay cheap. When those do not reach the restored
 * position, painting them shows a half-filled page, or another part of the
 * chat, that jumps once the backfill lands. State set in a layout effect
 * re-renders before paint, so those pages are never on screen. Runs after the
 * restore effect, which sets the target and glues the viewport to it.
 */
export function useCoverRestoredScreen(
  { loadSettledRef, loadTargetRef, paneVisible, scrollRef, sessionKey }: RestoringLoad,
  { hiddenCount, paneBudget, renderBudget, setRenderBudget }: MountedRows
): void {
  useLayoutEffect(() => {
    const viewport = scrollRef.current

    if (!viewport || !paneVisible || loadSettledRef.current || hiddenCount === 0 || renderBudget >= paneBudget) {
      return
    }

    if (!coversRestoredScreen(viewport, loadTargetRef.current)) {
      setRenderBudget(budget => Math.min(paneBudget, budget * COVER_GROWTH))
    }
  }, [
    hiddenCount,
    loadSettledRef,
    loadTargetRef,
    paneBudget,
    paneVisible,
    renderBudget,
    scrollRef,
    sessionKey,
    setRenderBudget
  ])
}
