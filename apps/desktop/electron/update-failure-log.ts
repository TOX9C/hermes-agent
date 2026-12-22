/**
 * The one file to hand to an agent when an update stops.
 *
 * A failed update leaves its story in several places: the hand-off script's output, the updater's
 * receipt, and for a merge conflict its own report. This gathers them into one Markdown file under
 * `logs/update_failures/`, and words the request that goes with it.
 */

import fs from 'node:fs'
import path from 'node:path'

import { receiptDirectory, UPDATE_RECEIPT_POINTERS } from './update-stop-remedy'

const HANDOFF_LOG_TAIL_BYTES = 48 * 1024
const KEPT_LOGS = 20

export interface UpdateFailure {
  /** What the updater told the user. */
  message: string
  /** The checkout the update was changing. */
  repository: string
  exitCode?: number | null
  /** The hand-off run, so an older run's receipt is never quoted as this one's. */
  runId?: string | null
  stopClass?: string | null
}

export interface UpdateFailureLog {
  path: string
  prompt: string
}

/** The hermes root's `logs/`: a profile home keeps its update records in the root. */
function logsDirectory(hermesHome: string): string {
  return path.dirname(receiptDirectory(hermesHome))
}

function readTail(file: string, bytes: number): string {
  let handle: number | null = null

  try {
    handle = fs.openSync(file, 'r')
    const { size } = fs.fstatSync(handle)
    const length = Math.min(size, bytes)
    const buffer = Buffer.alloc(length)
    fs.readSync(handle, buffer, 0, length, size - length)

    return buffer.toString('utf8')
  } catch {
    return ''
  } finally {
    if (handle !== null) {
      fs.closeSync(handle)
    }
  }
}

function readReceipt(hermesHome: string, runId: string | null | undefined): string {
  if (!runId) {
    return ''
  }

  for (const name of UPDATE_RECEIPT_POINTERS) {
    const text = readTail(path.join(receiptDirectory(hermesHome), name), 256 * 1024)

    try {
      if (JSON.parse(text)?.correlation_id === runId) {
        return text.trim()
      }
    } catch {
      // Missing or half-written: the next pointer may hold this run.
    }
  }

  return ''
}

/** Log output may itself contain a fence, so use one longer than any it holds. */
function fenced(language: string, text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(run => run[0].length))
  const fence = '`'.repeat(longest + 1)

  return `${fence}${language}\n${text.trimEnd()}\n${fence}`
}

/** What to paste into an agent. Self-contained: the agent has not seen this window. */
export function updateFailurePrompt(logPath: string, repository: string): string {
  const guide = path.join(repository, 'MY_HERMES_BUILD.md')
  const guideLine = fs.existsSync(guide) ? ` and ${guide} (what this custom build changes and must keep)` : ''

  return [
    `Updating my Hermes failed. Read ${logPath}${guideLine}.`,
    '',
    `Work in ${repository}. Merge the latest origin/main into my current branch, resolve any conflicts so that both my changes and upstream's keep working, and fix whatever stopped the update.`,
    'Run the checks that cover what you touched, then rebuild and open the app with scripts/build-my-hermes-app.sh --launch.',
    'Do not discard my commits or uncommitted work, and tell me what you kept from each side.'
  ].join('\n')
}

function pruneOldLogs(directory: string): void {
  const logs = fs
    .readdirSync(directory)
    .filter(name => /^update-failure-.*\.md$/.test(name))
    .sort()

  for (const name of logs.slice(0, Math.max(0, logs.length - KEPT_LOGS))) {
    fs.rmSync(path.join(directory, name), { force: true })
  }
}

export function writeUpdateFailureLog(hermesHome: string, failure: UpdateFailure, now = new Date()): UpdateFailureLog {
  const logs = logsDirectory(hermesHome)
  const directory = path.join(logs, 'update_failures')
  const file = path.join(directory, `update-failure-${now.toISOString().replace(/[:.]/g, '-')}.md`)
  const receipt = readReceipt(hermesHome, failure.runId)
  const output = readTail(path.join(logs, 'desktop-update-handoff.log'), HANDOFF_LOG_TAIL_BYTES)
  const conflict = failure.stopClass === 'merge_conflict' ? path.join(logs, 'update_conflicts', 'latest-conflict.md') : null
  const prompt = updateFailurePrompt(file, failure.repository)

  const sections = [
    '# Hermes update failure',
    [
      `- **When:** ${now.toISOString()}`,
      `- **Checkout:** \`${failure.repository}\``,
      ...(failure.exitCode === undefined || failure.exitCode === null ? [] : [`- **Exit code:** ${failure.exitCode}`]),
      ...(failure.stopClass ? [`- **Stopped at:** \`${failure.stopClass}\``] : []),
      ...(conflict ? [`- **Conflict report:** \`${conflict}\``] : [])
    ].join('\n'),
    `## What went wrong\n\n${failure.message.trim() || 'The updater gave no reason.'}`,
    `## Ask an agent\n\n${fenced('text', prompt)}`,
    ...(conflict ? [`## Conflict report\n\n${readTail(conflict, HANDOFF_LOG_TAIL_BYTES) || '(not found)'}`] : []),
    ...(receipt ? [`## Update receipt\n\n${fenced('json', receipt)}`] : []),
    `## Updater output (last part)\n\n${output ? fenced('text', output) : 'No updater output was recorded.'}`
  ]

  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, `${sections.join('\n\n')}\n`, { encoding: 'utf8', mode: 0o600 })
  pruneOldLogs(directory)

  return { path: file, prompt }
}
