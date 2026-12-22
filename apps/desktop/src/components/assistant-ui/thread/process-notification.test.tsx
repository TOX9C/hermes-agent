import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { toChatMessages } from '@/lib/chat-messages'
import { toRuntimeMessage } from '@/lib/chat-runtime'
import type { SessionMessage } from '@/types/hermes'

import { stubThreadEnvironment, ThreadRuntime } from '../test-utils'

import { Thread } from '.'

stubThreadEnvironment()
afterEach(cleanup)

it('renders legacy and current process completions as tool disclosures without interpreting their output', () => {
  const headline = 'Background process proc_example completed normally (exit code 0).'
  const output = 'Command: node verify.mjs\nOutput:\n# literal output\n[not a link](https://example.com)'
  const content = `[IMPORTANT: ${headline}\n${output}]`

  for (const display of [
    {},
    {
      display_kind: 'process_complete',
      display_metadata: { display_text: 'Background Process Finished: node verify.mjs' }
    }
  ]) {
    const messages = toChatMessages([{ role: 'user', content, timestamp: 1, ...display } as SessionMessage]).map(
      toRuntimeMessage
    )

    const { container, getByRole, unmount } = render(
      <ThreadRuntime messages={messages}>
        <Thread />
      </ThreadRuntime>
    )

    const title = display.display_metadata?.display_text ?? headline
    const toggle = getByRole('button', { name: title })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.closest('[data-conversation-scaffold]')).toBeTruthy()
    expect(container.textContent).not.toContain('# literal output')
    expect(container.querySelector('details')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain(output)
    expect(container.querySelector('a[href="https://example.com"]')).toBeNull()

    fireEvent.click(toggle)
    expect(container.textContent).not.toContain('# literal output')
    unmount()
  }
})

it('renders cron deliveries as a completed routine divider instead of a user bubble', () => {
  const messages = toChatMessages([
    {
      role: 'user',
      content:
        '[Cronjob "morning-brief" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\nToday is clear.',
      timestamp: 1,
      display_kind: 'internal_notification'
    } as SessionMessage
  ]).map(toRuntimeMessage)

  const { container, getByRole } = render(
    <ThreadRuntime messages={messages}>
      <Thread />
    </ThreadRuntime>
  )

  expect(container.querySelector('[data-slot="aui_routine-completion"]')).toBeTruthy()
  expect(container.querySelector('[data-role="user"]')).toBeNull()
  expect(getByRole('button', { name: /Routine completed.*morning-brief/i })).toBeTruthy()

  fireEvent.click(getByRole('button', { name: /Routine completed.*morning-brief/i }))
  expect(container.textContent).toContain('Today is clear.')
})

it('renders failed legacy cron deliveries as a failed routine divider instead of a user bubble', () => {
  const messages = toChatMessages([
    {
      role: 'user',
      content:
        '[Cronjob "morning-brief" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\n⚠️ Cron \'morning-brief\' failed: no response within 300s.',
      timestamp: 1
    } as SessionMessage
  ]).map(toRuntimeMessage)

  const { container, getByRole } = render(
    <ThreadRuntime messages={messages}>
      <Thread />
    </ThreadRuntime>
  )

  expect(container.querySelector('[data-slot="aui_routine-completion"]')).toBeTruthy()
  expect(container.querySelector('[data-role="user"]')).toBeNull()
  expect(getByRole('button', { name: /Routine failed.*morning-brief/i })).toBeTruthy()
})
