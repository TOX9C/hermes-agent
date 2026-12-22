import { useStore } from '@nanostores/react'
import type { ReactElement } from 'react'

import { UpdateLogActions } from '@/app/update-failure-handoff'
import { $autoUpdate, $autoUpdateEnabled, type AutoUpdateState, setAutoUpdateEnabled } from '@/store/auto-update'

import { ToggleRow } from './primitives'

const files = (count: number): string => (count === 1 ? '1 file' : `${count} files`)

/** What the updater is doing, in one line. */
export function autoUpdateStatusLine({ behind, message, paths, phase }: AutoUpdateState): string {
  const changes = behind === 1 ? '1 new change' : `${behind} new changes`

  switch (phase) {
    case 'blocked':
      return `${changes} waiting. Your changes and the update both edit ${files(paths.length)}, so an agent has to merge them.`

    case 'checking':
      return 'Checking for changes…'

    case 'current':
      return 'Up to date.'

    case 'failed':
      return `The last try failed. ${message}`.trim()

    case 'installing':
      return 'Installing…'

    case 'scheduled':
      return `${changes} will install in a moment.`

    case 'waiting-changes':
      return `Waiting for ${files(paths.length)} to be committed in your Hermes folder.`

    case 'waiting-idle':
      return `${changes} ready. They install when you step away.`

    case 'waiting-turn':
      return `${changes} ready. They install when your agents finish.`

    default:
      return behind > 0 ? `${changes} ready for the next quiet moment.` : ''
  }
}

/** Settings ▸ About & Updates: keep this checkout on the latest upstream commit. */
export function AutoUpdateRow(): ReactElement | null {
  const enabled = useStore($autoUpdateEnabled)
  const state = useStore($autoUpdate)

  if (!window.hermesDesktop?.updates?.autoPreflight || state.phase === 'unsupported') {
    return null
  }

  const status = enabled ? autoUpdateStatusLine(state) : ''

  return (
    <ToggleRow
      below={
        enabled && (status || state.log) ? (
          <div className="grid gap-2 pt-1 text-xs text-muted-foreground" data-slot="auto-update-status">
            {status && <p role="status">{status}</p>}
            {state.log && <UpdateLogActions log={state.log} />}
          </div>
        ) : undefined
      }
      checked={enabled}
      description="Installs the latest Hermes and keeps your own changes. It waits until you are away and your agents are done."
      label="Update automatically"
      onChange={setAutoUpdateEnabled}
    />
  )
}
