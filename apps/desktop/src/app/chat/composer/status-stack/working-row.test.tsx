import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $activeSessionId, $busy } from '@/store/session'
import { $shellChoice } from '@/store/shell-variant'
import { $todosBySession } from '@/store/todos'
import { setSessionDraftingTool } from '@/store/tool-drafting'

import { $composerWorkingSessions } from './working-row'

import { ComposerStatusStack } from './index'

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
  setSessionDraftingTool('working-session', '')
})

it('shows the live working strip inside the Portal composer tray while busy and releases ownership on idle', async () => {
  renderStack()
  expect(screen.queryByRole('status')).toBeNull()

  act(() => $busy.set(true))
  const status = screen.getByRole('status', { name: 'Thinking' })
  expect(status.getAttribute('data-slot')).toBe('composer-working-row')
  expect(status.querySelector('[data-slot="aui_wait-glyph"]')).not.toBeNull()
  expect(status.querySelectorAll('.aui-wait-dot')).toHaveLength(3)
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
})
