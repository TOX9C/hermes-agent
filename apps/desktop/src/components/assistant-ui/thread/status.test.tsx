import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ComposerSurfaceProvider } from '@/app/chat/composer/scope'
import { $composerWorkingSessions } from '@/app/chat/composer/status-stack/working-row'
import { __resetElapsedTimerRegistryForTests } from '@/components/chat/activity-timer'
import { I18nProvider } from '@/i18n'
import { $providerWaitSessions, setSessionProviderWait } from '@/store/provider-wait'
import { $activeSessionId, $currentModel, $turnStartedAt } from '@/store/session'
import { $shellChoice } from '@/store/shell-variant'

import { ResponseLoadingIndicator } from './status'

function renderIndicator() {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <ResponseLoadingIndicator />
    </I18nProvider>
  )
}

describe('ResponseLoadingIndicator timer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    // useViewedInterval gates ticking on document focus + visibility; jsdom's
    // hasFocus() is unreliable across runners, so pin it (same as the
    // background-sync backstop tests).
    vi.spyOn(globalThis.document, 'hasFocus').mockReturnValue(true)
    __resetElapsedTimerRegistryForTests()
    // The ticking timer is a classic-shell affordance; the portal wait row shows none.
    $shellChoice.set(false)
  })

  afterEach(() => {
    cleanup()
    $activeSessionId.set(null)
    $turnStartedAt.set(null)
    $providerWaitSessions.set({})
    $composerWorkingSessions.set(new Set())
    $shellChoice.set(null)
    __resetElapsedTimerRegistryForTests()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('preserves each running session timer while switching between sessions', () => {
    $activeSessionId.set('session-a')
    $turnStartedAt.set(Date.now())
    const sessionA = renderIndicator()

    act(() => vi.advanceTimersByTime(5_000))
    expect(screen.getAllByText((_, node) => node?.textContent === '5s').length).toBeGreaterThan(0)
    sessionA.unmount()

    $activeSessionId.set('session-b')
    $turnStartedAt.set(Date.now())
    const sessionB = renderIndicator()

    act(() => vi.advanceTimersByTime(3_000))
    expect(screen.getAllByText((_, node) => node?.textContent === '3s').length).toBeGreaterThan(0)
    sessionB.unmount()

    $activeSessionId.set('session-a')
    $turnStartedAt.set(new Date('2026-01-01T00:00:00.000Z').getTime())
    renderIndicator()

    expect(screen.getAllByText((_, node) => node?.textContent === '8s').length).toBeGreaterThan(0)
  })

  it('names a prolonged provider wait in the existing response status row', () => {
    $activeSessionId.set('session-a')
    $turnStartedAt.set(Date.now())
    setSessionProviderWait('session-a', '⏳ waiting on local-model — 30s with no output yet')

    renderIndicator()

    expect(screen.getByText('⏳ waiting on local-model — 30s with no output yet')).toBeTruthy()
  })

  it('keeps the ticking timer out of the live region accessibility tree', () => {
    $activeSessionId.set('session-a')
    $turnStartedAt.set(Date.now())
    renderIndicator()

    act(() => vi.advanceTimersByTime(2_000))

    const status = screen.getByRole('status')
    const timer = [...status.querySelectorAll('[aria-hidden="true"]')].find(el => el.textContent === '2s')

    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(timer).toBeDefined()
  })

  it('shows the portal wait as Thinking with no timer and exposes the visible label to screen readers', () => {
    $shellChoice.set(true)
    $activeSessionId.set('session-a')
    $currentModel.set('anthropic/claude-opus-4.6')
    $turnStartedAt.set(Date.now())

    const { container } = renderIndicator()
    const label = () => container.querySelector('[data-slot="aui_wait-label"]')?.textContent
    expect(label()).toBe('Thinking')
    expect(screen.getByRole('status', { name: 'Thinking' })).toBeTruthy()
    expect(container.querySelector('[data-slot="aui_wait-glyph"]')).not.toBeNull()
    expect(container.querySelector('.dither')).toBeNull()

    void act(() => vi.advanceTimersByTime(10_000))
    expect(label()).toBe('Thinking')
    expect(screen.getByRole('status', { name: 'Thinking' })).toBeTruthy()
    expect(screen.queryAllByText((_, node) => node?.textContent === '10s')).toHaveLength(0)

    void act(() => vi.advanceTimersByTime(35_000))
    expect(label()).toBe('Still thinking')
    expect(screen.getByRole('status', { name: 'Still thinking' })).toBeTruthy()
    expect(container.querySelector('[data-slot="aui_response-loading"]')?.getAttribute('data-prolonged')).toBe('true')
    $currentModel.set('')
  })

  it('starts hidden-thinking copy from when thinking began, not earlier TTFT wait', () => {
    $activeSessionId.set('session-a')
    $turnStartedAt.set(Date.now())

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <ResponseLoadingIndicator />
      </I18nProvider>
    )

    // Wait 30s before reasoning arrives; switching to thinking must start at
    // "Thinking" rather than immediately jumping to "Still thinking".
    void act(() => vi.advanceTimersByTime(30_000))
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <ResponseLoadingIndicator thinking />
      </I18nProvider>
    )

    expect(screen.getByRole('status', { name: 'Thinking' })).toBeTruthy()
    expect(screen.getAllByText((_, node) => node?.textContent === '30s').length).toBeGreaterThan(0)

    void act(() => vi.advanceTimersByTime(25_000))
    expect(screen.getByRole('status', { name: 'Still thinking' })).toBeTruthy()
  })

  it('suppresses the transcript wait row in Portal while the composer tray owns the session or surface', () => {
    $shellChoice.set(true)
    $activeSessionId.set('session-owned')
    $turnStartedAt.set(Date.now())
    $composerWorkingSessions.set(new Set(['session-owned']))

    const bySession = renderIndicator()
    expect(screen.queryByRole('status')).toBeNull()
    bySession.unmount()

    // Fresh draft before runtime sessionId arrives: surfaceId still suppresses the duplicate row.
    $activeSessionId.set(null)
    $composerWorkingSessions.set(new Set(['fresh-surface']))

    const bySurface = render(
      <I18nProvider configClient={null} initialLocale="en">
        <ComposerSurfaceProvider value="fresh-surface">
          <ResponseLoadingIndicator />
        </ComposerSurfaceProvider>
      </I18nProvider>
    )
    expect(screen.queryByRole('status')).toBeNull()
    bySurface.unmount()
  })
})
