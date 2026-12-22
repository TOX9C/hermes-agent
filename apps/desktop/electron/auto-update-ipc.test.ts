import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { test } from 'vitest'

import { type AutoUpdateHost, isUpdateLog, preflightAutoUpdate } from './auto-update-ipc'
import { writeUpdateFailureLog } from './update-failure-log'

const posix = test.skipIf(process.platform === 'win32')

function host(overrides: Partial<AutoUpdateHost> = {}): AutoUpdateHost {
  return {
    git: () => 'git',
    hermesHome: fs.mkdtempSync(path.join(os.tmpdir(), 'auto-update-')),
    log: () => undefined,
    powerMonitor: { getSystemIdleTime: () => 42 },
    repository: () => '/repo',
    shell: { openPath: async () => '' },
    ...overrides
  }
}

posix('a conflict comes back with its files and a request that names the report', async () => {
  const answer = {
    behind: 3,
    branch: 'mine',
    message: '',
    paths: ['a.ts'],
    report_path: '/logs/latest-conflict.md',
    status: 'conflict',
    target_sha: 'abc'
  }

  const result = await preflightAutoUpdate(host({ runModule: async () => `notice\n${JSON.stringify(answer)}\n` }))

  assert.equal(result.status, 'conflict')
  assert.equal(result.behind, 3)
  assert.equal(result.idleSeconds, 42)
  assert.deepEqual(result.paths, ['a.ts'])
  assert.match(result.log?.prompt ?? '', /latest-conflict\.md/)
})

posix('a check that cannot run is an error with its reason, never a clean answer', async () => {
  for (const output of ['', 'not json', '{"status":"surprise"}']) {
    const result = await preflightAutoUpdate(host({ runModule: async () => output }))

    assert.equal(result.status, 'error')
    assert.notEqual(result.message, '')
  }
})

test('an install that is not a checkout is left alone', async () => {
  const result = await preflightAutoUpdate(host({ repository: () => null }))

  assert.equal(result.status, 'unsupported')
})

test('only the updater’s own logs can be opened from the window', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-update-'))
  const log = writeUpdateFailureLog(home, { message: 'boom', repository: '/repo' })

  assert.equal(isUpdateLog(home, log.path), true)
  assert.equal(isUpdateLog(home, path.join(path.dirname(log.path), '..', '..', 'secret.md')), false)
  assert.equal(isUpdateLog(home, '/etc/hosts'), false)
  assert.equal(isUpdateLog(home, null), false)
})

test('a failure log quotes output that contains fences, and old logs are pruned', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-update-'))
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true })
  fs.writeFileSync(path.join(home, 'logs', 'desktop-update-handoff.log'), 'before\n```\nafter\n')

  let last = ''

  for (let minute = 0; minute < 25; minute += 1) {
    last = writeUpdateFailureLog(home, { message: 'boom', repository: '/repo' }, new Date(Date.UTC(2026, 0, 1, 0, minute))).path
  }

  assert.match(fs.readFileSync(last, 'utf8'), /````text\nbefore\n```\nafter\n````/)
  assert.equal(fs.readdirSync(path.dirname(last)).length, 20)
})
