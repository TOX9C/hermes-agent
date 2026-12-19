import { useCallback, useContext, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { $lastChatRoute } from '@/app/shell/history-position'
import { $focusedStoredSessionId } from '@/store/session-focus'

import { RouteTileContext } from '../overlays/overlay-view'
import { isNewChatRoute, NEW_CHAT_ROUTE, sessionRoute } from '../routes'

function isBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.matches('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
    return true
  }

  if (target.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
    return true
  }

  if (
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]'
    )
  ) {
    return true
  }

  return false
}

/** Returns to the previous chat route when known, otherwise the focused session or chats home. */
export function useBackToChats() {
  const navigate = useNavigate()
  const location = useLocation()
  const routeTile = useContext(RouteTileContext)

  const backToChats = useCallback(() => {
    if (routeTile && (location.pathname === routeTile.path || location.pathname.startsWith(`${routeTile.path}/`))) {
      routeTile.close()

      return
    }

    const lastChat = $lastChatRoute.get()

    if (lastChat) {
      void navigate(lastChat)

      return
    }

    const sessionId = $focusedStoredSessionId.get()
    void navigate(sessionId ? sessionRoute(sessionId) : NEW_CHAT_ROUTE)
  }, [location.pathname, navigate, routeTile])

  useEffect(() => {
    if (isNewChatRoute(location.pathname)) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isBlockedTarget(event.target)) {
        return
      }

      event.preventDefault()
      backToChats()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [backToChats, location.pathname])

  return backToChats
}
