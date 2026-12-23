// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ChatMessage } from '@/lib/chat-messages'
import { setMessages } from '@/store/session'
import { setPortalPreferred } from '@/store/shell-variant'

import { HELD_SCREEN_MAX_MS, HeldScreen } from './held-screen'
import { SESSION_SWITCHING_ATTRIBUTE } from './session-switching'

interface PaneProps {
  chat: string
  loading?: boolean
  rows: string[]
  switching?: boolean
}

function Pane({ chat, loading = false, rows, switching = false }: PaneProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  return (
    <div data-chat-surface="" {...(switching ? { [SESSION_SWITCHING_ATTRIBUTE]: 'true' } : {})}>
      <div>
        <div data-slot="aui_thread-viewport" ref={scrollRef}>
          <div data-slot="aui_thread-content">
            {rows.map(row => (
              <div data-slot="aui_message-group" id={row} key={row}>
                {row}
              </div>
            ))}
          </div>
        </div>
        <div data-slot="aui_sticky-prompt-edge" data-sticky-prompt-edge={chat === 'a' ? '' : undefined} />
        <HeldScreen mounted={rows.length > 0} paneVisible scrollRef={scrollRef} sessionKey={chat} sessionLoading={loading} />
      </div>
    </div>
  )
}

const held = () => window.document.querySelector<HTMLElement>('[data-held-screen]')
const settle = () => act(async () => void (await Promise.resolve()))
const hasMessages = () => setMessages([{ id: 'm', parts: [], role: 'user' }] as unknown as ChatMessage[])

beforeEach(() => {
  setPortalPreferred(true)
  hasMessages()
  // Rows named "above …" lie over the top edge of a 600px screen, the rest on it.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.id.startsWith('above') ? new DOMRect(0, -300, 800, 200) : new DOMRect(0, 0, 800, 600)
  })
})

afterEach(() => {
  cleanup()
  setMessages([])
  setPortalPreferred(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('shows the old chat until the new one is revealed, never an empty pane', async () => {
  const view = render(<Pane chat="a" rows={['above old', 'old reply']} />)

  view.rerender(<Pane chat="b" rows={[]} />)
  await settle()
  expect(held()?.textContent).toBe('old reply')
  expect(held()?.querySelector<HTMLElement>('[data-slot="aui_message-group"]')?.style.height).toBe('200px')
  expect(held()?.querySelector('[data-sticky-prompt-edge]')).not.toBeNull()
  expect(held()?.inert).toBe(true)
  expect(held()?.parentElement?.hasAttribute('data-screen-held')).toBe(true)

  view.rerender(<Pane chat="b" rows={['new reply']} switching />)
  await settle()
  expect(held()?.textContent).toBe('old reply')

  view.rerender(<Pane chat="b" rows={['new reply']} />)
  await settle()
  expect(held()).toBeNull()
  expect(window.document.querySelector('[data-screen-held]')).toBeNull()
})

it('holds the old chat when its loading mask lands before the chat changes', async () => {
  const view = render(<Pane chat="a" rows={['old reply']} />)

  view.rerender(<Pane chat="a" loading rows={['old reply']} switching />)
  view.rerender(<Pane chat="b" loading rows={[]} switching />)
  await settle()
  expect(held()?.textContent).toBe('old reply')
})

it('keeps the text of a chat that empties and loads again', async () => {
  const view = render(<Pane chat="a" rows={['reply']} />)

  view.rerender(<Pane chat="a" rows={[]} />)
  await settle()
  expect(held()?.textContent).toBe('reply')
})

it('shows an empty chat as empty at once', async () => {
  const view = render(<Pane chat="a" rows={['old reply']} />)

  setMessages([])
  view.rerender(<Pane chat="new" rows={[]} />)
  await settle()
  expect(held()).toBeNull()
})

it('gives way when the new chat stays slow', async () => {
  vi.useFakeTimers()
  const view = render(<Pane chat="a" rows={['old reply']} />)

  view.rerender(<Pane chat="b" rows={[]} />)
  await settle()
  expect(held()).not.toBeNull()

  act(() => void vi.advanceTimersByTime(HELD_SCREEN_MAX_MS))
  expect(held()).toBeNull()
})
