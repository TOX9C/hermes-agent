import { type RefObject, useCallback, useEffect } from 'react'

import {
  onThreadEditClose,
  onThreadEditOpen,
  saveThreadScrollPosition,
  type ThreadScrollState
} from '@/store/thread-scroll'

export function useThreadEditHold(scrollRef: RefObject<HTMLElement | null>, stopScroll: () => void) {
  const endEditHold = useCallback(() => {
    scrollRef.current?.removeAttribute('data-editing')
  }, [scrollRef])

  // Inline edit grows a sticky bubble. Escape before focus/layout so the
  // resize-follow can't snap scrollTop; native anchoring holds the viewport.
  const beginEditHold = useCallback(() => {
    const el = scrollRef.current

    if (!el) {
      return
    }

    endEditHold()
    stopScroll()
    el.setAttribute('data-editing', 'true')
  }, [endEditHold, scrollRef, stopScroll])

  useEffect(() => onThreadEditOpen(beginEditHold), [beginEditHold])
  useEffect(() => onThreadEditClose(endEditHold), [endEditHold])
  useEffect(() => () => endEditHold(), [endEditHold])
}

export function useThreadBeforeUnloadSave(
  sessionKey: string | null | undefined,
  scrollStorageKey: string,
  loadSettledRef: RefObject<boolean>,
  restoredContentKeyRef: RefObject<string | null | undefined>,
  liveScrollStateRef: RefObject<ThreadScrollState>
): void {
  useEffect(() => {
    const storageKey = scrollStorageKey

    const flush = () => {
      if (sessionKey && loadSettledRef.current && restoredContentKeyRef.current === sessionKey) {
        saveThreadScrollPosition(sessionKey, liveScrollStateRef.current, storageKey)
      }
    }

    window.addEventListener('beforeunload', flush)

    return () => window.removeEventListener('beforeunload', flush)
  }, [liveScrollStateRef, loadSettledRef, restoredContentKeyRef, scrollStorageKey, sessionKey])
}
