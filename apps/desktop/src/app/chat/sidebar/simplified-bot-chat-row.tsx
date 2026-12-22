import { useStore } from '@nanostores/react'
import { type FocusEvent, memo, type ReactNode, useCallback, useId, useState } from 'react'

import { AgentOrb } from '@/components/ui/agent-orb'
import { RowButton } from '@/components/ui/row-button'
import { Tip } from '@/components/ui/tooltip'
import { $pluginRecords } from '@/contrib/plugins-store'
import { qualifiedAgentLabel } from '@/lib/machine-label'
import { useStoreSelector, useStoresSelector } from '@/lib/use-session-slice'
import { $openBotChat, $pendingBotOpen } from '@/plugins/hermes-bots/bot-state'
import { CANONICAL_CHAT_TITLE } from '@/plugins/hermes-bots/canonical-chat'
import { $lastRoster, botRosterKey } from '@/plugins/hermes-bots/data'
import { openRosterBot } from '@/plugins/hermes-bots/roster-actions'
import { botWorkspaceOwnerKey } from '@/plugins/hermes-bots/routing'
import { hydrateRosterBot } from '@/plugins/hermes-bots/row-helpers'
import { ID as BOT_MODE_ID } from '@/plugins/hermes-bots/shared'
import { recordIaAction } from '@/store/ia-metrics'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $sessionTiles } from '@/store/session-states'

import { startSimplifiedAgentSession } from './simplified-new-session-model'
import { agentTitleLabel, shortAgentName, type SimplifiedAgent } from './use-simplified-agents'

/** Whether Bot Mode's code is running in this window: enabled and loaded. An enabled plugin that failed
 *  (or has not finished) loading has nothing to route into, so the sidebar treats it as off. */
export function useBotModeLoaded(): boolean {
  return useStoreSelector($pluginRecords, records => records[BOT_MODE_ID]?.status === 'loaded')
}

function botChatAriaProps(ariaLabel: string | undefined, nameId: string, subtitleId: string, hasSubtitle: boolean) {
  if (ariaLabel) {
    return { 'aria-label': ariaLabel }
  }

  return {
    'aria-describedby': hasSubtitle ? subtitleId : undefined,
    'aria-labelledby': nameId
  }
}

/** The card's second line at rest: the bare count where slim and rows ask for it (the whole line
 *  stays what a screen reader hears), else the roster's description or the fallback on a card. */
function restingSubtitle(
  appearance: 'card' | 'hidden',
  count: string | undefined,
  description: string | undefined,
  fallbackSummary: ReactNode
): ReactNode {
  if (count !== undefined) {
    return (
      <>
        <span aria-hidden>{count}</span>
        {fallbackSummary && <span className="sr-only">{fallbackSummary}</span>}
      </>
    )
  }

  return appearance === 'card' ? description || fallbackSummary : undefined
}

/** Open an agent's conversation the same way clicking its sidebar row does:
 *  in Bot Mode, open the bot's canonical chat (most recent or new); otherwise start a new session. */
export function openSimplifiedAgentChat(
  agent: SimplifiedAgent,
  options: { botMode: boolean; roster: ReturnType<typeof $lastRoster.get> }
): void {
  recordIaAction('ia.session.opened_agent')

  if (options.botMode) {
    const bot = hydrateRosterBot(
      {
        name: agent.profile,
        connectionId: agent.connectionId ?? undefined,
        connectionKind: agent.connectionKind,
        connectionLabel: agent.gateway,
        targetProfile: agent.targetProfile || agent.profile,
        sourceScoped: Boolean(agent.connectionId)
      },
      options.roster
    )

    // The toast names the agent as this row does, never by another name the roster holds.
    void openRosterBot(bot, { label: agent.label })
  } else {
    startSimplifiedAgentSession(agent)
  }
}

interface SimplifiedBotChatRowProps {
  agent: SimplifiedAgent
  appearance?: 'card' | 'hidden'
  ariaLabel?: string
  summary?: ReactNode
  /** Latest chat title or preview line shown muted beneath the agent name when available. */
  preview?: string
  /** The card's second line when the roster has no description for the agent. */
  fallbackSummary?: ReactNode
  /** Slim and rows (store/portal-sidebar-style.ts): the bare chat count shown in place of the second
   *  line ('' when there are none); `fallbackSummary` stays what a screen reader hears. */
  count?: string
  /** True when one of this agent's chats is actively running a turn. */
  working?: boolean
  /** True while an enclosing agent card header is hovered, so trailing card controls keep the avatar awake. */
  hovered?: boolean
  onOpen?: () => void
}

function useRowSelected(bot: ReturnType<typeof hydrateRosterBot>, key: string): boolean {
  return useStoresSelector([$focusedStoredSessionId, $sessionTiles, $openBotChat], () => {
    const focused = $focusedStoredSessionId.get()
    if (!focused) {
      return false
    }

    const opened = $openBotChat.get()
    const tile = $sessionTiles.get().find(item => item.storedSessionId === focused)

    return (
      (tile?.workspaceMode === 'bots' &&
        tile.workspaceOwnerKey === botWorkspaceOwnerKey(bot) &&
        tile.workspaceTabTitle === CANONICAL_CHAT_TITLE) ||
      (opened?.key === key && (opened.openedSessionId === focused || opened.openedRegistryId === focused))
    )
  })
}

function useRowOrbInteraction(enabled: boolean) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const onBlur = useCallback((event: FocusEvent<HTMLButtonElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocused(false)
    }
  }, [])
  const onFocus = useCallback(() => setFocused(true), [])
  const onPointerEnter = useCallback(() => setHovered(true), [])
  const onPointerLeave = useCallback(() => setHovered(false), [])

  return {
    focused,
    hovered,
    handlers: enabled
      ? { onBlur, onFocus, onPointerCancel: onPointerLeave, onPointerEnter, onPointerLeave }
      : undefined
  }
}

export const SimplifiedBotChatRow = memo(function SimplifiedBotChatRow({
  agent,
  appearance = 'card',
  ariaLabel,
  summary,
  preview,
  fallbackSummary,
  count,
  working = false,
  hovered = false,
  onOpen
}: SimplifiedBotChatRowProps) {
  const roster = useStore($lastRoster)
  // An agent's own ongoing chat is Bot Mode's. With the plugin off the agent is still a profile:
  // its name starts a new chat with it, as New chat does.
  const botMode = useBotModeLoaded()
  const nameId = useId()
  const previewId = useId()
  const subtitleId = useId()
  const showOrb = appearance !== 'hidden'
  const interaction = useRowOrbInteraction(showOrb)

  const bot = hydrateRosterBot(
    {
      name: agent.profile,
      connectionId: agent.connectionId ?? undefined,
      connectionKind: agent.connectionKind,
      connectionLabel: agent.gateway,
      targetProfile: agent.targetProfile || agent.profile,
      sourceScoped: Boolean(agent.connectionId)
    },
    roster
  )

  const key = botRosterKey(bot)
  const subtitle = summary || restingSubtitle(appearance, count, bot.description, fallbackSummary)
  // "Dev 1 · T3 Operator" on one line lost its end to an ellipsis: the job takes the second line, and
  // an agent with no job in its name shows its latest chat there instead.
  const role = appearance === 'card' ? agentTitleLabel(agent.label) : ''
  const secondLine = role || (appearance === 'card' && !summary ? preview : undefined)
  const loading = useStoreSelector($pendingBotOpen, pending => pending?.key === key)

  // This row's own flag, not the focused id: opening any chat re-renders only the rows it lights.
  const selected = useRowSelected(bot, key)

  return (
    <Tip label={appearance === 'hidden' ? qualifiedAgentLabel(agent.label, agent.gateway) : undefined}>
      <RowButton
        {...botChatAriaProps(ariaLabel, role ? `${nameId} ${previewId}` : nameId, subtitleId, Boolean(subtitle))}
        {...interaction.handlers}
        aria-busy={loading || undefined}
        aria-current={selected ? 'page' : undefined}
        className="portal-agent-chat"
        data-appearance={appearance}
        disabled={loading}
        onClick={() => {
          if (onOpen) {
            recordIaAction('ia.session.opened_agent')
            onOpen()
          } else {
            openSimplifiedAgentChat(agent, { botMode, roster })
          }
        }}
      >
        <span
          aria-hidden="true"
          className="portal-agent-working-indicator"
          data-slot="agent-working-indicator"
          data-working={working ? 'true' : undefined}
        />
        {showOrb && (
          <AgentOrb
            className="portal-agent-avatar"
            connectionId={agent.connectionId}
            focused={interaction.focused}
            hovered={hovered || interaction.hovered}
            mood={working ? 'working' : 'idle'}
            profile={agent.profile}
            selected={selected || working}
          />
        )}
        <span className="portal-agent-text">
          <Tip label={appearance === 'hidden' ? undefined : agent.label} placement="row">
            <span className="portal-agent-name" id={nameId}>
              {role ? shortAgentName(agent.label) : agent.label}
            </span>
          </Tip>
          {secondLine && (
            <span className="portal-agent-preview" data-slot="agent-preview" id={previewId}>
              {secondLine}
            </span>
          )}
          {subtitle && (
            <span className="portal-agent-subtitle" data-fallback={secondLine ? 'true' : undefined} id={subtitleId}>
              {subtitle}
            </span>
          )}
        </span>
      </RowButton>
    </Tip>
  )
})
