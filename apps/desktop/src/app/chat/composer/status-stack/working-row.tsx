import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type CSSProperties, useEffect, useMemo } from 'react'

import { useComposerScope } from '@/app/chat/composer/scope'
import { toolPresentVerb } from '@/components/assistant-ui/tool/run-summary'
import { AgentOrb } from '@/components/ui/agent-orb'
import { useI18n } from '@/i18n'
import { sessionCompacting } from '@/store/compaction'
import { $portalAgentAvatars, resolvePortalAgentAvatar } from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'
import { parseModelLoadWait, sessionProviderWait } from '@/store/provider-wait'
import { sessionDraftingTool } from '@/store/tool-drafting'

const COMPACTION_LABEL = 'Summarizing thread'

/** Sessions whose live working indicator is currently owned by the docked composer tray. */
export const $composerWorkingSessions = atom<ReadonlySet<string>>(new Set())

function claimWorkingSession(sessionKey: string): () => void {
  const next = new Set($composerWorkingSessions.get())
  next.add(sessionKey)
  $composerWorkingSessions.set(next)

  return () => {
    const after = new Set($composerWorkingSessions.get())
    if (after.delete(sessionKey)) {
      $composerWorkingSessions.set(after)
    }
  }
}

export function useAgentWorkingAccent(profile?: null | string, connectionId?: null | string): string {
  const storedAvatars = useStore($portalAgentAvatars)
  const profileColors = useStore($profileColors)

  return useMemo(() => {
    const resolved = resolvePortalAgentAvatar(profile, storedAvatars, profileColors, {}, connectionId)

    return resolved.grokbot && !resolved.image ? resolved.grokbot.color : resolved.mask.token
  }, [connectionId, profile, profileColors, storedAvatars])
}

interface ComposerWorkingRowProps {
  activeTodoTitle?: string
  sessionId: null | string
}

/**
 * Live agent-working strip nested inside the composer tray (Grokbot reference choreography):
 * agent avatar rises in, liquid-splits into three accent-tinted pulsing dots, merges back into
 * the living avatar as the shimmering activity label slides in.
 */
export function ComposerWorkingRow({ activeTodoTitle, sessionId }: ComposerWorkingRowProps) {
  const { t } = useI18n()
  const scope = useComposerScope()
  const accent = useAgentWorkingAccent(scope.profile || undefined, scope.connectionId)
  const compacting = useStore(useMemo(() => sessionCompacting(sessionId), [sessionId]))
  const drafting = useStore(useMemo(() => sessionDraftingTool(sessionId), [sessionId]))
  const providerWait = useStore(useMemo(() => sessionProviderWait(sessionId), [sessionId]))

  useEffect(() => {
    if (!sessionId) {
      return
    }

    return claimWorkingSession(sessionId)
  }, [sessionId])

  const label = useMemo(() => {
    if (compacting) {
      return COMPACTION_LABEL
    }

    if (providerWait) {
      const load = parseModelLoadWait(providerWait)
      if (load) {
        return load.kind === 'load' ? t.assistant.thread.loadingLocalModel(load.model) : t.assistant.thread.processingPrompt
      }

      return providerWait
    }

    if (drafting?.name) {
      return toolPresentVerb(drafting.name)
    }

    if (activeTodoTitle?.trim()) {
      return activeTodoTitle.trim()
    }

    return t.assistant.thread.thinking
  }, [activeTodoTitle, compacting, drafting?.name, providerWait, t.assistant.thread])

  const style = { ['--working-accent' as string]: accent } as CSSProperties

  return (
    <div
      aria-label={label}
      aria-live="polite"
      className="composer-working-row"
      data-slot="composer-working-row"
      role="status"
      style={style}
    >
      <span aria-hidden="true" className="aui-wait-glyph-cell" data-slot="aui_wait-glyph">
        <AgentOrb
          className="aui-wait-avatar"
          connectionId={scope.connectionId}
          mood="working"
          profile={scope.profile || undefined}
          size={22}
        />
        <span className="aui-wait-dots" data-slot="aui_wait-dots">
          <span className="aui-wait-dot aui-wait-dot-left" />
          <span className="aui-wait-dot aui-wait-dot-center" />
          <span className="aui-wait-dot aui-wait-dot-right" />
        </span>
      </span>
      <span className="composer-working-label-wrap min-w-0">
        <span className="aui-wait-label min-w-0 truncate" data-slot="composer-working-label" key={label}>
          {label}
        </span>
      </span>
    </div>
  )
}
