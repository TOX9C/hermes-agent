import { AssistantRuntimeProvider, type ThreadMessage, useExternalStoreRuntime } from '@assistant-ui/react'
import { act } from '@testing-library/react'
import { expect } from 'vitest'

import { TranscriptWindowProvider, type TranscriptWindowValue } from './transcript-window'

import { Thread } from '.'

export const VIEWPORT_SLOT = 'aui_thread-viewport'

export function viewportEl(container: HTMLElement): HTMLElement {
  const el = container.querySelector(`[data-slot="${VIEWPORT_SLOT}"]`) as HTMLElement | null
  expect(el).toBeTruthy()

  return el!
}

export async function settleScroll(ticks = 3) {
  await act(async () => {
    for (let tick = 0; tick < ticks; tick += 1) {
      await new Promise<void>(resolve => window.setTimeout(resolve, 0))
    }
  })
}

export const createdAt = new Date('2026-08-01T00:00:00.000Z')

export function sessionMessages(key: string, turns = 1): ThreadMessage[] {
  return Array.from({ length: turns }, (_, index) => [
    {
      id: `u-${key}-${index}`,
      role: 'user',
      content: [{ type: 'text', text: `message ${index} in ${key}` }],
      attachments: [],
      createdAt,
      metadata: { custom: {} }
    } as ThreadMessage,
    {
      id: `a-${key}-${index}`,
      role: 'assistant',
      content: [{ type: 'text', text: `response ${index} in ${key}` }],
      status: { type: 'complete', reason: 'stop' },
      createdAt,
      metadata: { unstable_state: null, unstable_annotations: [], unstable_data: [], steps: [], custom: {} }
    } as ThreadMessage
  ]).flat()
}

interface ScrollHarnessProps {
  isRunning?: boolean
  messages: ThreadMessage[]
  sessionKey: string | null
  scrollProfile?: string
  sessionId?: string | null
  clampToComposer?: boolean
  window?: TranscriptWindowValue
}

export function ScrollHarness({
  isRunning = false,
  messages,
  sessionKey,
  scrollProfile,
  sessionId,
  window,
  clampToComposer
}: ScrollHarnessProps) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    isRunning,
    messages,
    onNew: async () => {}
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TranscriptWindowProvider value={window ?? { olderAvailable: false, expandWindow: () => {} }}>
        <Thread
          clampToComposer={clampToComposer}
          scrollProfile={scrollProfile}
          sessionId={sessionId}
          sessionKey={sessionKey}
        />
      </TranscriptWindowProvider>
    </AssistantRuntimeProvider>
  )
}
