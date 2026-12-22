import type { ThreadMessage } from '@assistant-ui/react'
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { $activeSessionId } from '@/store/session'
import { $shellChoice } from '@/store/shell-variant'
import { $toolDisclosureStates, setToolViewMode } from '@/store/tool-view'

import { stubThreadEnvironment, stubThreadViewportSize, ThreadRuntime, userMessage } from '../test-utils'
import { Thread } from '../thread'

import { LIVE_STEPS } from './turn-work-fold'

stubThreadEnvironment()
stubThreadViewportSize()

const call = (index: number) => ({
  type: 'tool-call' as const,
  toolCallId: `call-${index}`,
  toolName: 'terminal',
  args: { command: `step ${index}` },
  argsText: JSON.stringify({ command: `step ${index}` }),
  result: { exit_code: 0, stdout: `out ${index}` }
})

const reply = (count: number, running: boolean): ThreadMessage =>
  ({
    id: 'a-1',
    role: 'assistant',
    content: [
      ...Array.from({ length: count }, (_, index) => call(index)),
      ...(running ? [] : [{ type: 'text', text: 'All done.' }])
    ],
    status: running ? { type: 'running' } : { type: 'complete', reason: 'stop' },
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    metadata: { unstable_state: null, unstable_annotations: [], unstable_data: [], steps: [], custom: {} }
  }) as unknown as ThreadMessage

const view = (message: ThreadMessage) => (
  <ThreadRuntime messages={[userMessage(), message]}>
    <Thread />
  </ThreadRuntime>
)

const rows = (container: HTMLElement) => container.querySelectorAll('[data-tool-row]').length
const line = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-slot="aui_turn-work-summary"][data-state="live"]')

describe('a running turn in the redesign', () => {
  beforeEach(() => {
    $shellChoice.set(true)
    $activeSessionId.set('sess-live-fold')
    $toolDisclosureStates.set({})
    setToolViewMode('product')
  })

  afterEach(() => {
    cleanup()
    $activeSessionId.set(null)
    $shellChoice.set(null)
  })

  it('shows the same few rows however many steps it has done, and folds them all when it ends', async () => {
    const { container, rerender } = render(view(reply(5, true)))
    await waitFor(() => expect(line(container)?.textContent).toContain('2 earlier steps'))
    expect(rows(container)).toBe(LIVE_STEPS)

    rerender(view(reply(12, true)))
    await waitFor(() => expect(line(container)?.textContent).toContain('9 earlier steps'))
    expect(rows(container)).toBe(LIVE_STEPS)

    rerender(view(reply(12, false)))
    await waitFor(() => expect(rows(container)).toBe(0))
    expect(line(container)).toBeNull()
  })

  it('opens onto every step, and that does not leave the finished turn open', async () => {
    const { container, rerender } = render(view(reply(8, true)))
    await waitFor(() => expect(line(container)).not.toBeNull())

    fireEvent.click(within(line(container)!).getByRole('button'))
    await waitFor(() => expect(rows(container)).toBe(8))

    rerender(view(reply(8, false)))
    await waitFor(() => expect(rows(container)).toBe(0))
  })

  it('keeps a step the reader opened in view as later steps arrive', async () => {
    const { container, rerender } = render(view(reply(3, true)))
    await waitFor(() => expect(rows(container)).toBe(3))
    $toolDisclosureStates.set({ 'tool-entry:a-1:tool:call-0': true })

    rerender(view(reply(8, true)))
    await waitFor(() => expect(line(container)).not.toBeNull())
    expect(rows(container)).toBe(8)
  })
})
