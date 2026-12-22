import { useStore } from '@nanostores/react'
import { type ComponentProps, type PointerEvent, useState } from 'react'

import { AgentOrb } from '@/components/ui/agent-orb'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useStoreSelector } from '@/lib/use-session-slice'
import { $botMeta, $lastRoster } from '@/plugins/hermes-bots/data'
import { isBotPinned } from '@/plugins/hermes-bots/hidden-bots'
import { screenBotOwnFirst } from '@/plugins/hermes-bots/screen-portal'
import { $portalPinnedAgents, agentSidebarKey } from '@/store/agent-sidebar-preferences'
import { $focusedStoredSessionId } from '@/store/session-focus'

import { sessionRowKey } from '../simplified-session-identity'
import { agentKey, agentOwner, shortAgentName, type SimplifiedAgent } from '../use-simplified-agents'

import { $portalAgentDrag } from './portal-agent-drag'
import { PortalAgentContextMenu } from './portal-agent-menu'

interface PortalPinnedAgentTilesProps {
  agents: SimplifiedAgent[]
  /** Whether the chat on screen belongs to this agent. The list's rows answer the same question the
   *  same way, so a tile and a row never light up for two different agents. */
  isViewed: (focusedSessionId: null | string, agent: SimplifiedAgent) => boolean
  onOpen: (agent: SimplifiedAgent) => void
  onOpenSettings?: (agent: SimplifiedAgent) => void
  /** Press on a tile: past a few px it lifts the tile (reorder among tiles, or drop on the list to unpin). */
  onTilePointerDown?: (event: PointerEvent<HTMLElement>, agent: SimplifiedAgent) => void
  query?: string
}

/** Shared pin union: generic portal pins plus Bot Mode pins, with no duplicates. */
export function usePinnedAgentKeys(agents: readonly SimplifiedAgent[] = []): Set<string> {
  const meta = useStore($botMeta)
  const roster = useStore($lastRoster)
  const genericPinned = useStore($portalPinnedAgents)
  const keys = new Set(genericPinned)

  for (const agent of agents) {
    if (isAgentPinnedToTiles(agent, genericPinned, roster, meta)) {
      keys.add(agentKey(agent))
    }
  }

  for (const row of roster) {
    if (isBotPinned(row, meta)) {
      keys.add(
        agentSidebarKey({
          connectionId: row.route?.connectionId ?? row.connectionId ?? null,
          profile: row.route?.targetProfile || row.route?.profile || row.name || 'default'
        })
      )
    }
  }

  return keys
}

export function isAgentPinnedToTiles(
  agent: SimplifiedAgent,
  genericPinned: readonly string[],
  roster: ReturnType<typeof $lastRoster.get>,
  meta: ReturnType<typeof $botMeta.get>
): boolean {
  const owner = agentOwner(agent)
  const ownerKey = agentSidebarKey(owner)

  return genericPinned.includes(ownerKey) || isBotPinned(screenBotOwnFirst(owner, roster), meta)
}

/** The tiles in the order they are drawn: pinned agents (one per owner, narrowed by `query`), in the
 *  order the user pinned or arranged them; Bot Mode pins the user never arranged follow in list order. */
export function orderPinnedAgents(
  agents: readonly SimplifiedAgent[],
  genericPinned: readonly string[],
  roster: ReturnType<typeof $lastRoster.get>,
  meta: ReturnType<typeof $botMeta.get>,
  query = ''
): SimplifiedAgent[] {
  const needle = query.trim().toLowerCase()
  const seen = new Set<string>()

  const pinned = agents.filter(agent => {
    const ownerKey = agentSidebarKey(agentOwner(agent))

    if (seen.has(ownerKey)) {
      return false
    }

    if (needle && !agent.label.toLowerCase().includes(needle)) {
      return false
    }

    if (!isAgentPinnedToTiles(agent, genericPinned, roster, meta)) {
      return false
    }

    seen.add(ownerKey)

    return true
  })

  const rank = (agent: SimplifiedAgent) => {
    const index = genericPinned.indexOf(agentSidebarKey(agentOwner(agent)))

    return index === -1 ? Number.MAX_SAFE_INTEGER : index
  }

  // Array#sort is stable: unranked tiles keep the list's order.
  return pinned.sort((a, b) => rank(a) - rank(b))
}

interface PinnedAgentTileProps extends Omit<ComponentProps<typeof Button>, 'children'> {
  active: boolean
  agent: SimplifiedAgent
}

function PinnedAgentTile({
  active,
  agent,
  onBlur,
  onFocus,
  onPointerCancel,
  onPointerEnter,
  onPointerLeave,
  ...rest
}: PinnedAgentTileProps) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  return (
    <Button
      {...rest}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false)
        }
        onBlur?.(event)
      }}
      onFocus={event => {
        setFocused(true)
        onFocus?.(event)
      }}
      onPointerCancel={event => {
        setHovered(false)
        onPointerCancel?.(event)
      }}
      onPointerEnter={event => {
        setHovered(true)
        onPointerEnter?.(event)
      }}
      onPointerLeave={event => {
        setHovered(false)
        onPointerLeave?.(event)
      }}
      type="button"
      variant="ghost"
    >
      <AgentOrb
        connectionId={agent.connectionId}
        focused={focused}
        hovered={hovered}
        profile={agent.profile}
        selected={active}
        size={44}
      />
      <Tip label={agent.label} placement="row">
        <span>{shortAgentName(agent.label)}</span>
      </Tip>
    </Button>
  )
}

function OrphanPinnedChatRow({
  onResume,
  row
}: {
  onResume: (id: string, row?: SessionInfo) => void
  row: SessionInfo
}) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const title = row.title?.trim() || 'Untitled chat'

  return (
    <button
      aria-label={title}
      className="portal-orphan-pinned-row"
      data-session-key={sessionRowKey(row)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false)
        }
      }}
      onClick={() => onResume(row.id, row)}
      onFocus={() => setFocused(true)}
      onPointerCancel={() => setHovered(false)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      type="button"
    >
      <Codicon aria-hidden className="portal-pinned-glyph" name="pin" size="0.75rem" />
      <AgentOrb
        className="portal-orphan-pinned-avatar"
        focused={focused}
        hovered={hovered}
        profile={row.profile || 'default'}
        size={18}
      />
      <Tip label={title}>
        <span className="portal-orphan-pinned-title">{title}</span>
      </Tip>
    </button>
  )
}

/** Pinned agents rendered as compact rounded-square tiles in normal scroll flow. While an agent row is
 *  lifted the tiles become its drop target (an empty zone when none is pinned yet), with an insertion
 *  bar where it would land; a lifted tile reorders among them. */
export function PortalPinnedAgentTiles({
  agents,
  isViewed,
  onOpen,
  onOpenSettings,
  onTilePointerDown,
  query = ''
}: PortalPinnedAgentTilesProps) {
  const meta = useStore($botMeta)
  const roster = useStore($lastRoster)
  const genericPinned = useStore($portalPinnedAgents)
  const focusedSessionId = useStore($focusedStoredSessionId)
  const draggingAgent = useStoreSelector($portalAgentDrag, drag => drag?.source.kind === 'agent')
  const liftedTile = useStoreSelector($portalAgentDrag, drag => (drag?.source.kind === 'tile' ? drag.source.ownerKey : null))
  const dropHover = useStoreSelector($portalAgentDrag, drag => drag?.target?.kind === 'tiles')
  // The tile the insertion bar sits before; '' = after the last tile; null = no bar.
  const insertBefore = useStoreSelector($portalAgentDrag, drag =>
    drag?.target?.kind === 'tiles' ? (drag.target.beforeOwnerKey ?? '') : null
  )
  const pinned = orderPinnedAgents(agents, genericPinned, roster, meta, query)

  if (pinned.length === 0) {
    if (!draggingAgent) {
      return null
    }

    return (
      <div
        aria-label="Drag here to pin"
        className="portal-pinned-agent-drop-zone"
        data-drop-hover={dropHover ? 'true' : undefined}
        data-slot="pinned-agent-drop-zone"
      >
        <Codicon aria-hidden name="pin" size="0.875rem" />
        <span>Drag here to pin</span>
      </div>
    )
  }

  const lastKey = agentSidebarKey(agentOwner(pinned[pinned.length - 1]))
  // A lifted tile dropped right where it is changes nothing: no bar next to itself.
  const barBefore = insertBefore === liftedTile ? null : insertBefore

  return (
    <div
      aria-label="Pinned agents"
      className="portal-pinned-agent-tiles"
      data-dragging={draggingAgent ? 'true' : undefined}
      data-drop-hover={dropHover ? 'true' : undefined}
      data-slot="pinned-agent-tiles"
    >
      {pinned.map(agent => {
        const ownerKey = agentSidebarKey(agentOwner(agent))
        const active = isViewed(focusedSessionId, agent)
        const settingsAction = onOpenSettings ?? onOpen
        const insert =
          barBefore === ownerKey
            ? 'before'
            : barBefore === '' && ownerKey === lastKey && liftedTile !== lastKey
              ? 'after'
              : undefined

        return (
          <PortalAgentContextMenu
            agent={agent}
            hidden={false}
            key={ownerKey}
            moveDownDisabled
            moveUpDisabled
            onOpen={() => settingsAction(agent)}
            pending={false}
          >
            <PinnedAgentTile
              active={active}
              agent={agent}
              aria-label={agent.label}
              className="portal-pinned-agent-tile"
              data-active={active ? 'true' : undefined}
              data-agent-key={agentKey(agent)}
              data-agent-label={agent.label}
              data-dragging={liftedTile === ownerKey ? 'true' : undefined}
              data-insert={insert}
              data-pinned-owner-key={ownerKey}
              onClick={() => onOpen(agent)}
              onPointerDown={onTilePointerDown ? event => onTilePointerDown(event, agent) : undefined}
            />
          </PortalAgentContextMenu>
        )
      })}
    </div>
  )
}

interface PortalOrphanPinnedChatsProps {
  onResume: (id: string, row?: SessionInfo) => void
  sessions: readonly SessionInfo[]
}

/** Pinned chats whose agent has no visible group in the list (e.g. tile-pinned, hidden, or
 *  missing), shown as compact single-line rows directly under the tiles with no header or box. */
export function PortalOrphanPinnedChats({ onResume, sessions }: PortalOrphanPinnedChatsProps) {
  if (sessions.length === 0) {
    return null
  }

  return (
    <div className="portal-orphan-pinned-chats" data-slot="orphan-pinned-chats">
      {sessions.map(row => (
        <OrphanPinnedChatRow key={sessionRowKey(row)} onResume={onResume} row={row} />
      ))}
    </div>
  )
}
