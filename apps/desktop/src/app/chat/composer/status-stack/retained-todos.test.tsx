// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

import type { ClientSessionState } from '@/app/types'
import type { ChatMessage } from '@/lib/chat-messages'
import { setMessages, setSelectedStoredSessionId } from '@/store/session'
import { $sessionStates } from '@/store/session-states'
import { clearSessionTodos, restoreSessionTodosFromSnapshot } from '@/store/todos'

import { ComposerStatusStack } from './index'

vi.stubGlobal(
  'ResizeObserver',
  class {
    disconnect() {}
    observe() {}
    unobserve() {}
  }
)

const STORED = 'stored-retained'
const RUNTIME = 'runtime-retained'

const snapshot = {
  revision: 3,
  todos: [
    { content: 'Already done', id: 'one', status: 'completed' },
    { content: 'Still open', id: 'two', status: 'pending' }
  ]
}

const transcript = [
  {
    id: 'reply',
    parts: [{ args: {}, result: snapshot, toolCallId: 'call', toolName: 'todo_list', type: 'tool-call' }],
    role: 'assistant'
  }
] as unknown as ChatMessage[]

const stack = (sessionId: null | string) => (
  <MemoryRouter initialEntries={[`/${STORED}`]}>
    <ComposerStatusStack queue={null} sessionId={sessionId} />
  </MemoryRouter>
)

const previousTasks = () => screen.queryByRole('button', { name: /Previous tasks 1\/2/ })

afterEach(() => {
  cleanup()
  clearSessionTodos(RUNTIME)
  $sessionStates.set({})
  setMessages([])
  setSelectedStoredSessionId(null)
})

it('shows the previous tasks with the transcript, before and after the runtime binds', () => {
  setSelectedStoredSessionId(STORED)
  setMessages(transcript)
  const view = render(stack(null))

  expect(previousTasks()).toBeTruthy()

  act(() => {
    restoreSessionTodosFromSnapshot(RUNTIME, snapshot, false)
    $sessionStates.set({ [RUNTIME]: { messages: transcript, storedSessionId: STORED } as unknown as ClientSessionState })
  })
  view.rerender(stack(RUNTIME))

  expect(previousTasks()).toBeTruthy()
})

it("never offers another chat's tasks while the route is ahead of the transcript", () => {
  setSelectedStoredSessionId('stored-other')
  setMessages(transcript)
  render(stack(null))

  expect(previousTasks()).toBeNull()
})
