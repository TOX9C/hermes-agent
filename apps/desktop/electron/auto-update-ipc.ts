/**
 * What the renderer's automatic updater needs from the machine: whether an update of this checkout
 * would merge cleanly, whether anyone is at the computer, and a log to hand over when one fails.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

import type { IpcMain, PowerMonitor, Shell } from 'electron'

import { updateFailurePrompt, writeUpdateFailureLog } from './update-failure-log'
import { receiptDirectory } from './update-stop-remedy'
import { resolveInstallationLauncher } from './updater-process'
import { sourceUpdateEnvironment } from './updater/checkout-source'

export type AutoUpdateStatus = 'clean' | 'conflict' | 'dirty' | 'error' | 'unsupported' | 'up_to_date'

export interface AutoUpdatePreflight {
  status: AutoUpdateStatus
  branch: string
  behind: number
  targetSha: string
  /** Conflicting files, or the uncommitted ones that hold the update back. */
  paths: string[]
  message: string
  /** Seconds since the last key press or pointer move anywhere on this computer. */
  idleSeconds: number
  /** For a conflict: the report to hand to an agent, and what to say with it. */
  log: { path: string; prompt: string } | null
}

export interface AutoUpdateHost {
  git: () => string
  hermesHome: string
  /** The checkout this app updates, or null when it is not one (a packaged install). */
  repository: () => string | null
  log: (line: string) => void
  powerMonitor: Pick<PowerMonitor, 'getSystemIdleTime'>
  shell: Pick<Shell, 'openPath'>
  /** Test seam: runs the installation's own Python module and returns its stdout. */
  runModule?: (repository: string, args: string[]) => Promise<string>
}

const STATUSES: ReadonlySet<string> = new Set(['clean', 'conflict', 'dirty', 'error', 'up_to_date'])
const PREFLIGHT_TIMEOUT_MS = 5 * 60 * 1000

async function runInstalledModule(host: AutoUpdateHost, repository: string, args: string[]): Promise<string> {
  const launcher = resolveInstallationLauncher(repository, false, host.hermesHome)

  if (!launcher) {
    throw new Error('The Hermes launcher for this checkout is missing.')
  }

  const { stdout } = await promisify(execFile)(launcher, ['--run-module', 'hermes_cli.update_customizations', ...args], {
    cwd: repository,
    encoding: 'utf8',
    env: await sourceUpdateEnvironment(repository, host.hermesHome),
    maxBuffer: 4 * 1024 * 1024,
    timeout: PREFLIGHT_TIMEOUT_MS
  })

  return stdout
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])

export async function preflightAutoUpdate(host: AutoUpdateHost): Promise<AutoUpdatePreflight> {
  const repository = host.repository()
  const idleSeconds = host.powerMonitor.getSystemIdleTime()
  const none = { behind: 0, branch: '', idleSeconds, log: null, message: '', paths: [], targetSha: '' }

  if (!repository || process.platform === 'win32') {
    return { ...none, status: 'unsupported' }
  }

  try {
    const run = host.runModule ?? ((root: string, args: string[]) => runInstalledModule(host, root, args))
    const root = path.dirname(path.dirname(receiptDirectory(host.hermesHome)))
    const output = await run(repository, ['--repo', repository, '--hermes-root', root, '--git', host.git()])
    // The launcher may print notices first; the answer is the last line.
    const answer = JSON.parse(output.trim().split('\n').at(-1) ?? '') as Record<string, unknown>
    const status = String(answer.status)

    if (!STATUSES.has(status)) {
      throw new Error(`The update check answered "${status}".`)
    }

    const report = typeof answer.report_path === 'string' ? answer.report_path : ''

    return {
      behind: Number(answer.behind) || 0,
      branch: String(answer.branch ?? ''),
      idleSeconds,
      log: report ? { path: report, prompt: updateFailurePrompt(report, repository) } : null,
      message: String(answer.message ?? ''),
      paths: strings(answer.paths),
      status: status as AutoUpdateStatus,
      targetSha: String(answer.target_sha ?? '')
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    host.log(`[updates] automatic update check failed: ${message}`)

    return { ...none, message, status: 'error' }
  }
}

/** Only the updater's own logs: this path comes back from the renderer. */
export function isUpdateLog(hermesHome: string, file: unknown): file is string {
  if (typeof file !== 'string' || !file.endsWith('.md')) {
    return false
  }

  const logs = path.dirname(receiptDirectory(hermesHome))
  const resolved = path.resolve(file)

  return ['update_failures', 'update_conflicts'].some(name => path.dirname(resolved) === path.join(logs, name))
}

export function registerAutoUpdateIpc(ipcMain: Pick<IpcMain, 'handle'>, host: AutoUpdateHost): void {
  ipcMain.handle('hermes:updates:auto:preflight', () => preflightAutoUpdate(host))

  ipcMain.handle('hermes:updates:failure:write', (_event, message: unknown) =>
    writeUpdateFailureLog(host.hermesHome, {
      message: typeof message === 'string' ? message : '',
      repository: host.repository() ?? ''
    })
  )

  ipcMain.handle('hermes:updates:failure:open', async (_event, file: unknown) => {
    if (!isUpdateLog(host.hermesHome, file) || !fs.existsSync(file)) {
      return { ok: false }
    }

    const error = await host.shell.openPath(file)

    return { ok: !error }
  })
}
