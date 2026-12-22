import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { UpdateLog } from '@/global'
import { copyUpdatePrompt, logUpdateFailure, openUpdateLog } from '@/store/auto-update'

/** A failed update's way to an agent: the saved log, and the request to paste with it. */
export function UpdateLogActions({ log }: { log: UpdateLog }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={() => void copyUpdatePrompt(log)} size="sm" variant="outline">
        Copy for an agent
      </Button>
      <Button onClick={() => openUpdateLog(log)} size="sm" variant="ghost">
        Open log
      </Button>
    </div>
  )
}

/** Saves the failure the update window is showing, then offers it. Nothing shows if it cannot be saved. */
export function UpdateFailureHandoff({ message }: { message: string }) {
  const [log, setLog] = useState<null | UpdateLog>(null)

  useEffect(() => {
    let current = true
    void logUpdateFailure(message).then(saved => current && setLog(saved))

    return () => {
      current = false
    }
  }, [message])

  if (!log) {
    return null
  }

  return (
    <div className="grid min-w-0 justify-items-center gap-2 text-center" data-slot="update-failure-handoff">
      <p className="text-xs text-muted-foreground">An agent can fix this. The details are saved in a log.</p>
      <UpdateLogActions log={log} />
      <p className="w-full truncate font-mono text-[0.6875rem] text-muted-foreground" title={log.path}>
        {log.path}
      </p>
    </div>
  )
}
