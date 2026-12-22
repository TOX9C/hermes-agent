/**
 * Keeps this checkout on the latest upstream commit without being asked.
 *
 * Main answers one question an hour: would the newest commit merge cleanly into this branch right
 * now? If it would, and nobody is using the computer or an agent, Hermes gives a minute's notice
 * and updates. If it would not, nothing is touched and the user gets a log to hand to an agent.
 */

import { atom } from 'nanostores'

import type { AutoUpdatePreflight, UpdateLog } from '@/global'
import { writeClipboardText } from '@/lib/clipboard'
import { Codecs, persistentAtom } from '@/lib/persisted'
import { dismissNotification, notify } from '@/store/notifications'
import { $workingSessionIds } from '@/store/session-states'
import { $updateApply, applyUpdates } from '@/store/updates'

const FIRST_CHECK_MS = 3 * 60 * 1000
const CHECK_EVERY_MS = 60 * 60 * 1000
/** An update that is only waiting for a quiet moment looks for one more often. */
const RETRY_WHEN_BUSY_MS = 10 * 60 * 1000
const NOTICE_MS = 60 * 1000
const AWAY_SECONDS = 5 * 60
/** Upstream lands many commits a day and each install restarts the app. */
export const MIN_INSTALL_GAP_MS = 12 * 60 * 60 * 1000

const SAME_FAILURE_MS = 60 * 1000

const NOTICE_ID = 'auto-update-notice'
const PROBLEM_ID = 'auto-update-problem'

export type AutoUpdatePhase =
  | 'blocked'
  | 'checking'
  | 'current'
  | 'failed'
  | 'idle'
  | 'installing'
  | 'scheduled'
  | 'unsupported'
  | 'waiting-changes'
  | 'waiting-idle'
  | 'waiting-turn'

export interface AutoUpdateState {
  phase: AutoUpdatePhase
  behind: number
  /** Conflicting files, or the uncommitted ones being waited on. */
  paths: readonly string[]
  message: string
  log: null | UpdateLog
}

const IDLE: AutoUpdateState = { behind: 0, log: null, message: '', paths: [], phase: 'idle' }

export const $autoUpdateEnabled = persistentAtom('hermes.desktop.autoUpdate.enabled.v1', true, Codecs.bool)
export const $autoUpdate = atom<AutoUpdateState>(IDLE)

const $lastInstallAt = persistentAtom('hermes.desktop.autoUpdate.lastInstallAt.v1', 0, Codecs.json(value => Number(value) || 0))
/** The conflict already announced, so an hourly check does not repeat it. */
const $announcedProblem = persistentAtom('hermes.desktop.autoUpdate.announced.v1', '', Codecs.json(value => String(value ?? '')))

let timer: null | ReturnType<typeof setTimeout> = null
let running = false

const bridge = () => window.hermesDesktop?.updates

export function openUpdateLog(log: UpdateLog): void {
  void bridge()
    ?.openFailureLog?.(log.path)
    .then(result => {
      if (!result.ok) {
        notify({ kind: 'error', message: log.path, title: 'Could not open the update log' })
      }
    })
}

export async function copyUpdatePrompt(log: UpdateLog): Promise<void> {
  await writeClipboardText(log.prompt)
  notify({ kind: 'success', message: 'Paste it to an agent. It names the log and says what to do.', title: 'Copied' })
}

let lastFailure: null | { at: number; log: Promise<null | UpdateLog>; message: string } = null

/** Save what is known about a failure Hermes survived, for an agent to read. */
export function logUpdateFailure(message: string): Promise<null | UpdateLog> {
  // The update window and the automatic updater both report a failed automatic update: one file.
  if (lastFailure && lastFailure.message === message && Date.now() - lastFailure.at < SAME_FAILURE_MS) {
    return lastFailure.log
  }

  const log = Promise.resolve(bridge()?.writeFailureLog?.(message))
    .then(saved => saved ?? null)
    .catch(() => null)

  lastFailure = { at: Date.now(), log, message }

  return log
}

function announceProblem(title: string, message: string, log: null | UpdateLog): void {
  notify({
    ...(log
      ? {
          action: { label: 'Copy for an agent', onClick: () => void copyUpdatePrompt(log) },
          secondaryAction: { label: 'Open log', onClick: () => openUpdateLog(log) }
        }
      : {}),
    durationMs: 0,
    id: PROBLEM_ID,
    kind: 'warning',
    message,
    persistent: true,
    title
  })
}

function schedule(delay: number): void {
  if (timer !== null) {
    clearTimeout(timer)
  }

  timer = setTimeout(() => void runAutoUpdate(), delay)
}

/** Put the automatic update off without turning it off. */
function postpone(): void {
  // The notice also closes because the update starts or is turned off; only a person closing it
  // finds the update still scheduled.
  if ($autoUpdate.get().phase !== 'scheduled') {
    return
  }

  $autoUpdate.set(IDLE)
  $lastInstallAt.set(Date.now())
  dismissNotification(NOTICE_ID)
  schedule(CHECK_EVERY_MS)
}

async function install(): Promise<void> {
  $autoUpdate.set({ ...$autoUpdate.get(), phase: 'installing' })
  dismissNotification(NOTICE_ID)

  // A minute is long enough for someone to come back and start a turn.
  if (!$autoUpdateEnabled.get() || $workingSessionIds.get().length > 0 || $updateApply.get().applying) {
    $autoUpdate.set({ ...$autoUpdate.get(), phase: 'waiting-turn' })
    schedule(RETRY_WHEN_BUSY_MS)

    return
  }

  $lastInstallAt.set(Date.now())
  const result = await applyUpdates()

  if (result.ok || result.handedOff || result.manual) {
    return
  }

  const message = result.message || result.error || 'The update did not start.'
  const log = await logUpdateFailure(message)
  $autoUpdate.set({ ...$autoUpdate.get(), log, message, phase: 'failed' })
  announceProblem('Hermes could not update itself', message, log)
  schedule(CHECK_EVERY_MS)
}

function settle(check: AutoUpdatePreflight): number {
  const seen = { behind: check.behind, log: check.log, message: check.message, paths: check.paths }

  if (check.status !== 'conflict') {
    $announcedProblem.set('')
    dismissNotification(PROBLEM_ID)
  }

  switch (check.status) {
    case 'conflict': {
      $autoUpdate.set({ ...seen, phase: 'blocked' })
      const problem = [...check.paths].sort().join('\n')

      if ($announcedProblem.get() !== problem) {
        $announcedProblem.set(problem)
        const files = check.paths.length === 1 ? '1 file' : `${check.paths.length} files`
        announceProblem(
          'An update needs your help',
          `The latest Hermes and your own changes both edit ${files}. Nothing was changed.`,
          check.log
        )
      }

      return CHECK_EVERY_MS
    }

    case 'clean': {
      if (Date.now() - $lastInstallAt.get() < MIN_INSTALL_GAP_MS) {
        $autoUpdate.set({ ...seen, phase: 'idle' })

        return CHECK_EVERY_MS
      }

      if ($workingSessionIds.get().length > 0) {
        $autoUpdate.set({ ...seen, phase: 'waiting-turn' })

        return RETRY_WHEN_BUSY_MS
      }

      if (check.idleSeconds < AWAY_SECONDS) {
        $autoUpdate.set({ ...seen, phase: 'waiting-idle' })

        return RETRY_WHEN_BUSY_MS
      }

      $autoUpdate.set({ ...seen, phase: 'scheduled' })
      notify({
        action: { label: 'Not now', onClick: postpone },
        durationMs: 0,
        icon: 'sync',
        id: NOTICE_ID,
        kind: 'info',
        message: `${check.behind === 1 ? '1 new change' : `${check.behind} new changes`} from upstream. Hermes will restart.`,
        onDismiss: postpone,
        persistent: true,
        secondaryAction: { label: 'Update now', onClick: () => void install() },
        title: 'Updating in a minute'
      })

      return NOTICE_MS
    }

    case 'dirty':
      $autoUpdate.set({ ...seen, phase: 'waiting-changes' })

      return CHECK_EVERY_MS

    case 'error':
      $autoUpdate.set({ ...seen, phase: 'failed' })

      return CHECK_EVERY_MS

    case 'unsupported':
      $autoUpdate.set({ ...IDLE, phase: 'unsupported' })

      return 0

    default:
      $autoUpdate.set({ ...seen, phase: 'current' })

      return CHECK_EVERY_MS
  }
}

/** One look: check, then install, wait or explain. */
export async function runAutoUpdate(): Promise<void> {
  if ($autoUpdate.get().phase === 'scheduled') {
    return install()
  }

  const preflight = bridge()?.autoPreflight

  if (running || !preflight || !$autoUpdateEnabled.get() || $updateApply.get().applying) {
    return
  }

  running = true
  $autoUpdate.set({ ...$autoUpdate.get(), phase: 'checking' })

  try {
    const delay = settle(await preflight())

    if (delay > 0) {
      schedule(delay)
    }
  } catch (error) {
    $autoUpdate.set({ ...IDLE, message: error instanceof Error ? error.message : String(error), phase: 'failed' })
    schedule(CHECK_EVERY_MS)
  } finally {
    running = false
  }
}

export function setAutoUpdateEnabled(enabled: boolean): void {
  $autoUpdateEnabled.set(enabled)
  stopAutoUpdate()

  if (enabled) {
    void runAutoUpdate()
  }
}

/** Main window only: one window decides when the app restarts. */
export function startAutoUpdate(): void {
  if (timer === null && bridge()?.autoPreflight && $autoUpdateEnabled.get()) {
    schedule(FIRST_CHECK_MS)
  }
}

export function stopAutoUpdate(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }

  if ($autoUpdate.get().phase !== 'unsupported') {
    $autoUpdate.set(IDLE)
  }

  dismissNotification(NOTICE_ID)
}
