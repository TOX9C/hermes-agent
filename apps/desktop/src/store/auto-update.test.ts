// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AutoUpdatePreflight } from '@/global'

const mocks = vi.hoisted(() => ({ applyUpdates: vi.fn(), working: [] as string[] }))

vi.mock('@/store/updates', async () => {
  const { atom } = await import('nanostores')

  return { $updateApply: atom({ applying: false }), applyUpdates: mocks.applyUpdates }
})
vi.mock('@/store/session-states', () => ({ $workingSessionIds: { get: () => mocks.working } }))
vi.mock('@/lib/clipboard', () => ({ writeClipboardText: vi.fn(async () => undefined) }))

const { writeClipboardText } = await import('@/lib/clipboard')
const { $notifications, clearNotifications, dismissNotification } = await import('@/store/notifications')
const { $autoUpdate, $autoUpdateEnabled, runAutoUpdate, setAutoUpdateEnabled, stopAutoUpdate } = await import('./auto-update')

const clean: AutoUpdatePreflight = {
  behind: 3,
  branch: 'custom',
  idleSeconds: 3600,
  log: null,
  message: '',
  paths: [],
  status: 'clean',
  targetSha: 'abc'
}

const log = { path: '/home/logs/update_conflicts/x.md', prompt: 'Read /home/logs/update_conflicts/x.md' }

function answer(preflight: Partial<AutoUpdatePreflight>) {
  const autoPreflight = vi.fn(async () => ({ ...clean, ...preflight }))
  const writeFailureLog = vi.fn(async () => log)
  window.hermesDesktop = { updates: { autoPreflight, writeFailureLog } } as unknown as typeof window.hermesDesktop

  return { autoPreflight, writeFailureLog }
}

const shown = () => $notifications.get().map(item => item.id)

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') })
  // Yesterday's install must not hold back this test's.
  vi.setSystemTime(Date.now() + Math.floor(Math.random() * 1e6) + 48 * 3600_000)
  window.localStorage.clear()
  mocks.applyUpdates.mockReset().mockResolvedValue({ handedOff: true, ok: true })
  mocks.working = []
  $autoUpdateEnabled.set(true)
})

afterEach(async () => {
  stopAutoUpdate()
  $notifications.set([])
  vi.useRealTimers()
})

describe('automatic updates', () => {
  // Each case moves the clock on by days so the one before it never counts as a recent install.
  let day = 0
  beforeEach(() => vi.setSystemTime(new Date('2027-02-01T00:00:00Z').getTime() + (day += 3) * 86_400_000))

  it('gives a minute of notice, then installs', async () => {
    answer({})
    await runAutoUpdate()

    expect(shown()).toEqual(['auto-update-notice'])
    expect(mocks.applyUpdates).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.applyUpdates).toHaveBeenCalledOnce()
    expect(shown()).toEqual([])
  })

  it('puts the update off when the notice is closed', async () => {
    answer({})
    await runAutoUpdate()
    dismissNotification('auto-update-notice')
    await vi.advanceTimersByTimeAsync(6 * 3600_000)

    expect(mocks.applyUpdates).not.toHaveBeenCalled()
  })

  it('keeps the notice up when a chat clears its own notifications', async () => {
    answer({})
    await runAutoUpdate()
    clearNotifications()

    expect(shown()).toEqual(['auto-update-notice'])
  })

  it('waits while an agent works, someone is at the computer, or files are uncommitted', async () => {
    mocks.working = ['session']
    answer({})
    await runAutoUpdate()
    expect($autoUpdate.get().phase).toBe('waiting-turn')

    mocks.working = []
    answer({ idleSeconds: 5 })
    await runAutoUpdate()
    expect($autoUpdate.get().phase).toBe('waiting-idle')

    answer({ paths: ['a.ts'], status: 'dirty' })
    await runAutoUpdate()
    expect($autoUpdate.get()).toMatchObject({ paths: ['a.ts'], phase: 'waiting-changes' })
    expect(mocks.applyUpdates).not.toHaveBeenCalled()
  })

  it('does not restart the app under a turn that began during the notice', async () => {
    answer({})
    await runAutoUpdate()
    mocks.working = ['session']
    await vi.advanceTimersByTimeAsync(60_000)

    expect(mocks.applyUpdates).not.toHaveBeenCalled()
    expect($autoUpdate.get().phase).toBe('waiting-turn')
  })

  it('announces a conflict once, with a log an agent can be given', async () => {
    answer({ log, paths: ['a.ts', 'b.ts'], status: 'conflict' })
    await runAutoUpdate()

    const [notice] = $notifications.get()
    expect(notice?.id).toBe('auto-update-problem')
    notice?.action?.onClick()
    expect(writeClipboardText).toHaveBeenCalledWith(log.prompt)

    $notifications.set([])
    await runAutoUpdate()
    expect(shown()).not.toContain('auto-update-problem')
    expect($autoUpdate.get()).toMatchObject({ log, phase: 'blocked' })
    expect(mocks.applyUpdates).not.toHaveBeenCalled()
  })

  it('writes a log when the update could not start', async () => {
    mocks.applyUpdates.mockResolvedValue({ error: 'updater-spawn-failed', message: 'No launcher.', ok: false })
    const { writeFailureLog } = answer({})
    await runAutoUpdate()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(writeFailureLog).toHaveBeenCalledWith('No launcher.')
    expect($autoUpdate.get()).toMatchObject({ log, phase: 'failed' })
  })

  it('does nothing once turned off', async () => {
    const { autoPreflight } = answer({})
    setAutoUpdateEnabled(false)
    await runAutoUpdate()

    expect(autoPreflight).not.toHaveBeenCalled()
  })
})
