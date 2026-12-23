import type { ThreadMessage } from '@assistant-ui/react'
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { rescopeConnectionScopedStores } from '@/lib/connection-scoped'
import { setActiveProfile } from '@/store/profile'
import { saveThreadScrollPosition } from '@/store/thread-scroll'

import { stubThreadEnvironment, stubThreadViewportSize } from '../test-utils'

import { ScrollHarness, sessionMessages, settleScroll, viewportEl } from './list-scroll-harness'
import { SESSION_SWITCHING_ATTRIBUTE, SESSION_SWITCHING_SAFETY_MS } from './session-switching'

stubThreadEnvironment()
stubThreadViewportSize()

const SCROLL_H = 5000
const CLIENT_H = 600
let scrollHeightValue = SCROLL_H

Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollHeightValue })
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => CLIENT_H })

beforeEach(() => {
  scrollHeightValue = SCROLL_H
  window.localStorage.clear()
  setActiveProfile('default')
  rescopeConnectionScopedStores(null)
})

describe('restoring a position the first rows do not reach', () => {
  it('opens at the latest message when the older page a position was saved on is gone', async () => {
    // Pages live in memory, positions on disk: after a relaunch the saved reply is not in the live tail.
    saveThreadScrollPosition('b', { anchor: { page: true, rowId: 42, y: 100 }, fromBottom: 800, kind: 'offset' })

    const { container } = render(
      <div data-chat-surface="">
        <ScrollHarness
          messages={sessionMessages('b', 3)}
          sessionKey="b"
          window={{ expandWindow: () => new Promise<boolean>(() => {}), historyPending: true, olderAvailable: true }}
        />
      </div>
    )

    await settleScroll(5)
    expect(container.querySelector('[data-chat-surface]')!.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBeNull()
    expect(viewportEl(container).scrollTop).toBe(SCROLL_H - CLIENT_H)
  })

  it('stays masked while a saved position is out of reach, then shows it in place', async () => {
    // The first open after a launch paints a cached tail that can end above the
    // saved position. Showing it would jump when the full history lands.
    const pendingHistory = { olderAvailable: true, expandWindow: () => new Promise<boolean>(() => {}) }
    saveThreadScrollPosition('b', { fromBottom: 800, kind: 'offset' })
    scrollHeightValue = 1000

    const surface = (turns: number) => (
      <div data-chat-surface="">
        <ScrollHarness messages={sessionMessages('b', turns)} sessionKey="b" window={pendingHistory} />
      </div>
    )

    const { container, rerender } = render(surface(1))
    const root = container.querySelector<HTMLElement>('[data-chat-surface]')!
    await settleScroll(5)
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBe('true')

    scrollHeightValue = 2000
    rerender(surface(3))
    await settleScroll(5)
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBeNull()
    expect(viewportEl(container).scrollTop).toBe(2000 - CLIENT_H - 800)
  })

  it('stays masked while the saved reply is missing from a cached tail tall enough to look ready', async () => {
    const pendingHistory = { olderAvailable: true, expandWindow: () => new Promise<boolean>(() => {}) }
    saveThreadScrollPosition('b', { anchor: { rowId: 42, y: 100 }, fromBottom: 800, kind: 'offset' })
    const history = sessionMessages('b', 3)
    Object.assign(history[1]!.metadata.custom, { rowId: 42 })

    const surface = (messages: ThreadMessage[]) => (
      <div data-chat-surface="">
        <ScrollHarness messages={messages} sessionKey="b" window={pendingHistory} />
      </div>
    )

    const { container, rerender } = render(surface(history.slice(4)))
    const root = container.querySelector<HTMLElement>('[data-chat-surface]')!
    await settleScroll(5)
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBe('true')

    rerender(surface(history))
    await settleScroll(5)
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBeNull()
  })

  it.each([1000, 2000])('waits for history that is still loading behind a cached tail of %ipx', async height => {
    saveThreadScrollPosition('b', { anchor: { rowId: 42, y: 100 }, fromBottom: 800, kind: 'offset' })
    const history = sessionMessages('b', 3)
    Object.assign(history[1]!.metadata.custom, { rowId: 42 })
    scrollHeightValue = height

    const surface = (messages: ThreadMessage[], historyPending: boolean) => (
      <div data-chat-surface="">
        <ScrollHarness
          messages={messages}
          sessionKey="b"
          window={{ expandWindow: () => {}, historyPending, olderAvailable: false }}
        />
      </div>
    )

    const { container, rerender } = render(surface(history.slice(4), true))
    const root = container.querySelector<HTMLElement>('[data-chat-surface]')!
    await settleScroll(5)
    // A first open can outlast the ordinary fallback timer.
    await act(() => new Promise(resolve => setTimeout(resolve, SESSION_SWITCHING_SAFETY_MS + 100)))
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBe('true')

    scrollHeightValue = 3000
    rerender(surface(history, false))
    await settleScroll(5)
    expect(root.getAttribute(SESSION_SWITCHING_ATTRIBUTE)).toBeNull()
  })
})
