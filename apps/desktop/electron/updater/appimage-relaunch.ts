import type { ChildProcess } from 'node:child_process'
import path from 'node:path'

import { LAUNCHER_READY_FD_ENV } from '../linux-launcher-ready'
import { restoreLaunchTmpdir } from '../linux-sandbox-relaunch'
import {
  APPIMAGE_ROLLBACK_BACKUP_ENV,
  canRelaunch,
  mountFreeEnv,
  type RelaunchRollback,
  spawnRelaunch
} from '../relaunch-target'
import { collectRelaunchArgs } from '../updater-process'

export interface RelaunchHost {
  argv: string[]
  execPath: string
  spawn: typeof spawnRelaunch
}

/**
 * Start the new AppImage once this process is gone, like every other self-relaunch on Linux
 * (app-relaunch.ts): started at once, as electron-updater does, it would lose the single-instance
 * lock to this process and quit, and it would inherit this image's mount entries.
 */
export function relaunchUpdatedAppImage(
  target: string,
  env: NodeJS.ProcessEnv,
  host: RelaunchHost = { argv: process.argv, execPath: process.execPath, spawn: spawnRelaunch },
  rollback?: RelaunchRollback
): ChildProcess {
  const childEnv: NodeJS.ProcessEnv = mountFreeEnv({ ...env }, target, host.execPath)
  delete childEnv[LAUNCHER_READY_FD_ENV]
  delete childEnv[APPIMAGE_ROLLBACK_BACKUP_ENV]
  restoreLaunchTmpdir(childEnv)

  // A launch without FUSE (--appimage-extract-and-run) must start the new image the same way.
  if (env.APPDIR && path.basename(env.APPDIR).startsWith('appimage_extracted_')) {
    childEnv.APPIMAGE_EXTRACT_AND_RUN = '1'
  }

  if (!canRelaunch(target, 'not restarting', childEnv)) {
    throw new Error(`Hermes was updated, but ${target} cannot be started. Start it yourself.`)
  }

  const args = collectRelaunchArgs(host.argv.slice(1))

  return rollback
    ? host.spawn(target, args, childEnv, host.execPath, { rollback })
    : host.spawn(target, args, childEnv, host.execPath)
}
