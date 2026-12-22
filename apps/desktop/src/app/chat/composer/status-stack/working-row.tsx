import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useState } from 'react'

import { useComposerScope, useComposerSurfaceId } from '@/app/chat/composer/scope'
import { toolPresentVerb } from '@/components/assistant-ui/tool/run-summary'
import { formatElapsed } from '@/components/chat/activity-timer'
import { AgentOrb } from '@/components/ui/agent-orb'
import { useI18n } from '@/i18n'
import { requestOneShot } from '@/lib/oneshot'
import { sessionCompacting } from '@/store/compaction'
import { $portalAgentAvatars, resolvePortalAgentAvatar } from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'
import { parseModelLoadWait, parseModelWait, providerWaitSince, sessionProviderWait } from '@/store/provider-wait'
import { sessionDraftingTool } from '@/store/tool-drafting'

const COMPACTION_LABEL = 'Summarizing thread'
const WORKING_LABEL_INSTRUCTIONS =
  'Turn the user request into a short activity label. Return only 2 to 5 words in present-progressive form, with no quotes, punctuation, or explanation. Do not copy the request verbatim. Examples include “Analyzing image”, “Researching competitors”, and “Reviewing code”.'
const workingLabelCache = new Map<string, string>()
const workingLabelRequests = new Map<string, Promise<string | null>>()

function workingLabelKey(ownerKey: string, prompt: string): string {
  return `${ownerKey}\0${prompt}`
}

function normalizeWorkingLabel(value: string): string | null {
  const label = value.replace(/["'`*_#]/g, '').replace(/[.!?:;,]+$/g, '').replace(/\s+/g, ' ').trim()

  if (!label || label.split(' ').length > 5) {
    return null
  }

  return label
}

function fallbackWorkingLabel(prompt: string): string {
  const normalized = prompt.toLowerCase()

  if (/\b(image|photo|picture|screenshot|vision)\b/.test(normalized)) {
    return 'Analyzing image'
  }

  if (/\b(code|bug|error|test|build|compile|typescript|python|javascript)\b/.test(normalized)) {
    return 'Reviewing code'
  }

  if (/\b(search|research|competitor|market|latest|news|look up)\b/.test(normalized)) {
    return 'Researching request'
  }

  if (/\b(write|draft|rewrite|edit|document|email)\b/.test(normalized)) {
    return 'Drafting response'
  }

  if (/\b(plan|schedule|organize|steps|roadmap)\b/.test(normalized)) {
    return 'Planning next steps'
  }

  return 'Working on request'
}

function requestWorkingLabel(ownerKey: string, prompt: string): Promise<string | null> {
  const key = workingLabelKey(ownerKey, prompt)
  const cached = workingLabelCache.get(key)

  if (cached) {
    return Promise.resolve(cached)
  }

  const inFlight = workingLabelRequests.get(key)

  if (inFlight) {
    return inFlight
  }

  const request = requestOneShot({
    input: prompt.slice(0, 4000),
    instructions: WORKING_LABEL_INSTRUCTIONS,
    maxTokens: 16,
    sessionId: null,
    task: 'title_generation',
    temperature: 0
  })
    .then(normalizeWorkingLabel)
    .then(label => {
      if (label) {
        workingLabelCache.set(key, label)
      }

      return label
    })
    .catch(() => null)
    .finally(() => {
      workingLabelRequests.delete(key)
    })

  workingLabelRequests.set(key, request)

  return request
}

function useGeneratedWorkingLabel(ownerKey: string, prompt: string, enabled: boolean): string {
  const [label, setLabel] = useState('')

  useEffect(() => {
    if (!enabled || !prompt.trim()) {
      setLabel('')
      return
    }

    let cancelled = false
    setLabel('')
    const promptText = prompt.trim()
    setLabel(fallbackWorkingLabel(promptText))
    void requestWorkingLabel(ownerKey, promptText).then(next => {
      if (!cancelled) {
        setLabel(next ?? fallbackWorkingLabel(promptText))
      }
    })

    return () => {
      cancelled = true
    }
  }, [enabled, ownerKey, prompt])

  return label
}

/** Sessions and surfaces whose live working indicator is currently owned by the docked composer tray. */
export const $composerWorkingSessions = atom<ReadonlySet<string>>(new Set())

const workingClaimCounts = new Map<string, number>()

function publishWorkingSessions(): void {
  $composerWorkingSessions.set(new Set(workingClaimCounts.keys()))
}

function claimWorkingKeys(keys: readonly string[]): () => void {
  for (const key of keys) {
    workingClaimCounts.set(key, (workingClaimCounts.get(key) ?? 0) + 1)
  }

  publishWorkingSessions()

  return () => {
    let changed = false

    for (const key of keys) {
      const remaining = (workingClaimCounts.get(key) ?? 0) - 1

      if (remaining > 0) {
        workingClaimCounts.set(key, remaining)
      } else if (workingClaimCounts.delete(key)) {
        changed = true
      }
    }

    if (changed) {
      publishWorkingSessions()
    }
  }
}

export function isComposerWorkingOwned(
  workingSessions: ReadonlySet<string>,
  sessionId: null | string,
  surfaceId: null | string
): boolean {
  return Boolean((sessionId && workingSessions.has(sessionId)) || (surfaceId && workingSessions.has(surfaceId)))
}

export function useAgentWorkingAccent(profile?: null | string, connectionId?: null | string): string {
  const storedAvatars = useStore($portalAgentAvatars)
  const profileColors = useStore($profileColors)

  return useMemo(() => {
    const resolved = resolvePortalAgentAvatar(profile, storedAvatars, profileColors, {}, connectionId)

    return resolved.grokbot && !resolved.image ? resolved.grokbot.color : resolved.mask.token
  }, [connectionId, profile, profileColors, storedAvatars])
}

const secondsSince = (since: number) => Math.max(0, Math.floor((Date.now() - since) / 1000))

/**
 * How long the model has been silent, counting on. Outside the live label, so a screen reader hears it once.
 * Unlike the app's other clocks it also runs without focus: this row is watched from another window or
 * screen, where a stopped count reads as a stuck agent.
 */
function WaitSeconds({ since }: { since: number }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since))

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') {
        setSeconds(secondsSince(since))
      }
    }

    tick()
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)

    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [since])

  return (
    <span aria-hidden className="composer-wait-seconds" data-slot="composer-wait-seconds">
      {formatElapsed(seconds)}
    </span>
  )
}

interface ComposerWorkingRowProps {
  activePrompt?: string
  activeTodoTitle?: string
  sessionId: null | string
}

/**
 * Live agent-working strip nested inside the composer tray (Grokbot reference choreography):
 * agent avatar rises in, liquid-splits into three accent-tinted pulsing dots, merges back into
 * the living avatar as the shimmering activity label slides in.
 */
export function ComposerWorkingRow({ activePrompt, activeTodoTitle, sessionId }: ComposerWorkingRowProps) {
  const { t } = useI18n()
  const scope = useComposerScope()
  const surfaceId = useComposerSurfaceId()
  const accent = useAgentWorkingAccent(scope.profile || undefined, scope.connectionId)
  const compacting = useStore(useMemo(() => sessionCompacting(sessionId), [sessionId]))
  const drafting = useStore(useMemo(() => sessionDraftingTool(sessionId), [sessionId]))
  const providerWait = useStore(useMemo(() => sessionProviderWait(sessionId), [sessionId]))
  const generatedPromptLabel = useGeneratedWorkingLabel(
    sessionId ?? surfaceId ?? 'draft',
    activePrompt ?? '',
    !compacting && !providerWait && !drafting?.name && !activeTodoTitle?.trim()
  )

  // Claim before paint so the transcript's pre-first-token placeholder never
  // flashes a duplicate "Thinking" row on the same frame the composer tray mounts.
  useLayoutEffect(() => {
    const keys = [sessionId, surfaceId].filter((key): key is string => Boolean(key))

    if (keys.length === 0) {
      return
    }

    return claimWorkingKeys(keys)
  }, [sessionId, surfaceId])

  const modelWait = useMemo(() => parseModelWait(providerWait), [providerWait])

  const label = useMemo(() => {
    if (compacting) {
      return COMPACTION_LABEL
    }

    if (providerWait) {
      const load = parseModelLoadWait(providerWait)
      if (load) {
        return load.kind === 'load' ? t.assistant.thread.loadingLocalModel(load.model) : t.assistant.thread.processingPrompt
      }

      return modelWait ? t.assistant.thread.waitingForModel(modelWait.model) : providerWait
    }

    if (drafting?.name) {
      return toolPresentVerb(drafting.name)
    }

    if (activeTodoTitle?.trim()) {
      return activeTodoTitle.trim()
    }

    if (generatedPromptLabel) {
      return generatedPromptLabel
    }

    return t.assistant.thread.thinking
  }, [activeTodoTitle, compacting, drafting?.name, generatedPromptLabel, modelWait, providerWait, t.assistant.thread])

  const style = { ['--working-accent' as string]: accent } as CSSProperties

  return (
    <div
      aria-label={label}
      aria-live="polite"
      className="composer-working-row"
      data-slot="composer-working-row"
      role="status"
      style={style}
      title={providerWait || undefined}
    >
      <span aria-hidden="true" className="aui-wait-glyph-cell" data-slot="aui_wait-glyph">
        <AgentOrb
          className="aui-wait-avatar"
          connectionId={scope.connectionId}
          mood="working"
          profile={scope.profile || undefined}
          selected
          size={22}
        />
      </span>
      <span className="composer-working-label-wrap min-w-0">
        <span className="aui-wait-label min-w-0 truncate" data-slot="composer-working-label" key={label}>
          {label}
        </span>
        {modelWait && !compacting && (
          <WaitSeconds key={providerWait} since={providerWaitSince(sessionId, modelWait.seconds)} />
        )}
      </span>
    </div>
  )
}
