import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ComposerSurfaceProvider } from '@/app/chat/composer/scope'
import { I18nProvider } from '@/i18n'
import { setSessionProviderWait } from '@/store/provider-wait'
import { $activeSessionId, $busy, $messages } from '@/store/session'
import { $shellChoice } from '@/store/shell-variant'
import { $todosBySession } from '@/store/todos'
import { setSessionDraftingTool } from '@/store/tool-drafting'

import { $composerWorkingSessions } from './working-row'

import { ComposerStatusStack } from './index'

const { requestOneShot } = vi.hoisted(() => ({ requestOneShot: vi.fn(async () => 'Analyzing image') }))

vi.mock('@/lib/oneshot', () => ({ requestOneShot }))

function renderStack(sessionId = 'working-session') {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <MemoryRouter initialEntries={['/settings']}>
        <ComposerStatusStack queue={null} sessionId={sessionId} />
      </MemoryRouter>
    </I18nProvider>
  )
}

beforeEach(() => {
  requestOneShot.mockResolvedValue('Analyzing image')
  $shellChoice.set(true)
  $activeSessionId.set('working-session')
  $busy.set(false)
})

afterEach(() => {
  cleanup()
  $busy.set(false)
  $activeSessionId.set(null)
  $shellChoice.set(null)
  $todosBySession.set({})
  $messages.set([])
  setSessionDraftingTool('working-session', '')
})

it('shows the live working strip inside the Portal composer tray while busy and releases ownership on idle', async () => {
  renderStack()
  expect(screen.queryByRole('status')).toBeNull()

  act(() => $busy.set(true))
  const status = screen.getByRole('status', { name: 'Thinking' })
  expect(status.getAttribute('data-slot')).toBe('composer-working-row')
  expect(status.querySelector('[data-slot="aui_wait-glyph"]')).not.toBeNull()
  expect(status.querySelector('[data-slot="aui_wait-dots"]')).toBeNull()
  expect($composerWorkingSessions.get().has('working-session')).toBe(true)

  act(() => setSessionDraftingTool('working-session', 'search_files'))
  expect(screen.getByRole('status', { name: 'Exploring' })).toBeTruthy()

  act(() => {
    setSessionDraftingTool('working-session', '')
    $busy.set(false)
  })
  await waitFor(() => expect($composerWorkingSessions.get().has('working-session')).toBe(false))
})

it('prefers the active in-progress todo title when no tool is drafting', () => {
  $todosBySession.set({
    'working-session': [
      { id: '1', content: 'Done item', status: 'completed' },
      { id: '2', content: 'Finding clearer images', status: 'in_progress' }
    ]
  })
  $busy.set(true)

  renderStack()
  expect(screen.getByRole('status', { name: 'Finding clearer images' })).toBeTruthy()
  // The line names the task, so the list itself waits for a click.
  expect(screen.getByRole('button', { name: /Tasks 1\/2/ }).getAttribute('aria-expanded')).toBe('false')
})

it('uses a generated activity label for the latest user prompt when no more specific status exists', async () => {
  $messages.set([
    {
      id: 'user-1',
      parts: [{ text: '  Review   this   prompt and explain the result  ', type: 'text' }],
      role: 'user'
    }
  ])
  $busy.set(true)

  renderStack()
  await waitFor(() => expect(screen.getByRole('status', { name: 'Analyzing image' })).toBeTruthy())
})

it('keeps a useful activity label when the auxiliary route is unavailable', async () => {
  requestOneShot.mockRejectedValueOnce(new Error('auxiliary route unavailable'))
  $messages.set([
    {
      id: 'user-1',
      parts: [{ text: 'Please review this TypeScript error', type: 'text' }],
      role: 'user'
    }
  ])
  $busy.set(true)

  renderStack()
  await waitFor(() => expect(screen.getByRole('status', { name: 'Reviewing code' })).toBeTruthy())
})

it('claims working ownership by surfaceId even before a fresh draft has a runtime sessionId', async () => {
  $activeSessionId.set(null)
  $busy.set(true)

  const view = render(
    <I18nProvider configClient={null} initialLocale="en">
      <MemoryRouter initialEntries={['/settings']}>
        <ComposerSurfaceProvider value="draft-surface">
          <ComposerStatusStack queue={null} sessionId={null} />
        </ComposerSurfaceProvider>
      </MemoryRouter>
    </I18nProvider>
  )

  expect(screen.getByRole('status', { name: 'Thinking' })).toBeTruthy()
  expect($composerWorkingSessions.get().has('draft-surface')).toBe(true)

  view.unmount()
  await waitFor(() => expect($composerWorkingSessions.get().has('draft-surface')).toBe(false))
})

it('counts on from a wait notice that the core sends only once', () => {
  vi.useFakeTimers()
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)

  try {
    $busy.set(true)
    renderStack()
    act(() => setSessionProviderWait('working-session', '⏳ waiting on codex/gpt-x — 60s waiting for the first stream chunk'))
    const status = screen.getByRole('status', { name: 'Waiting for gpt-x' })
    expect(status.textContent).toContain('1:00')
    act(() => {
      vi.advanceTimersByTime(65_000)
    })
    expect(status.textContent).toContain('2:05')
  } finally {
    setSessionProviderWait('working-session', '')
    focus.mockRestore()
    vi.useRealTimers()
  }
})
