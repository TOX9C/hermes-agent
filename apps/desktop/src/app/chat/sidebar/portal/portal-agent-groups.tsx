import { useStore } from '@nanostores/react'
import {
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState
} from 'react'

import type { AgentSettingsOwner } from '@/app/agent-settings/data'
import { SIDEBAR_PROFILE_GROUP_HEADER_AREA } from '@/app/routes'
import { Button } from '@/components/ui/button'
import { FadeScroll } from '@/components/ui/fade-scroll'
import { Tip } from '@/components/ui/tooltip'
import { useContributions } from '@/contrib'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { ChevronDown, Loader2, Plus } from '@/lib/icons'
import { qualifiedAgentLabel } from '@/lib/machine-label'
import { useStoreSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import { ensureBotMetadata } from '@/plugins/hermes-bots/canonical-chat'
import { $botMeta, $lastRoster, type BotMetaSnapshot, saveBotMeta } from '@/plugins/hermes-bots/data'
import { isBotPinned } from '@/plugins/hermes-bots/hidden-bots'
import { useBots } from '@/plugins/hermes-bots/i18n'
import { screenBotOwnFirst } from '@/plugins/hermes-bots/screen-portal'
import type { RosterRow } from '@/plugins/hermes-bots/types'
import { moveBotsToSection, placeBotSection } from '@/plugins/hermes-bots/user-sections'
import {
  $hiddenSidebarAgents,
  $portalPinnedAgents,
  agentSidebarKey,
  setPortalAgentPinned
} from '@/store/agent-sidebar-preferences'
import { $activeConnectionId } from '@/store/connections'
import { recordAction } from '@/store/desktop-metrics'
import { $hydratingSecondaryConnections } from '@/store/gateway-kept-routes'
import { recordIaAction } from '@/store/ia-metrics'
import {
  $portalMachineOrder,
  compareMachineOrder,
  machineOrderKey,
  moveAgentOrder,
  moveMachineOrder,
  persistAgentOrder,
  persistMachineOrder,
  reorderMachineList
} from '@/store/portal-agent-order'
import {
  $portalAgentProjects,
  activePortalProjects,
  agentPortalProjectsFor,
  clearPendingPortalProjectNewChat
} from '@/store/portal-projects'
import { $portalSidebarStyle, isCondensedSidebarStyle } from '@/store/portal-sidebar-style'
import { $activeGatewayProfile } from '@/store/profile'
import { $sessionProfilesTruncated, $sessionProfilesUsage, knownSessionOwner } from '@/store/session'
import { $sessionDotStateById } from '@/store/session-dot-state'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $sessionTiles } from '@/store/session-states'

import { type NewSessionSplitHandler, startNewSessionDrag } from '../../new-session-drag'
import { $pendingNewSessionTabs, newSessionTabKey } from '../../new-session-tab'
import { tileOwnerRoute } from '../../session-tile-owner'
import { agentRosterRow, useAgentSections } from '../agent-sections'
import { ProfileGroupHeaderSlot } from '../gateway-groups'
import { useHiddenAgentCopy } from '../hidden-agent-copy'
import { openSimplifiedAgentChat, SimplifiedBotChatRow, useBotModeLoaded } from '../simplified-bot-chat-row'
import { SimplifiedGatewayHeader } from '../simplified-gateway-header'
import { newChatOpensNewTab, newSessionSplitTarget, startSimplifiedAgentSession } from '../simplified-new-session-model'
import {
  agentKey,
  agentOwner,
  agentRowKey,
  agentTitleLabel,
  type SimplifiedAgent,
  type useSimplifiedAgents
} from '../use-simplified-agents'

import { type AgentChatCount, agentChatCount } from './agent-chat-cap'
import { $openAgentSheet, AgentSessionsSheet, toggleAgentSheet } from './agent-sessions-sheet'
import type { NewAgentOffer } from './new-agent-offers'
import { SearchHeldTip } from './portal-agent-collapse-tip'
import {
  $portalAgentDrag,
  beginPortalAgentPress,
  insertKeyAt,
  PortalAgentDragGhost,
  type PortalAgentDragSource,
  type PortalAgentDropTarget,
  usePortalAgentDragSource,
  usePortalAgentDropIndicator,
  usePortalSectionDropState
} from './portal-agent-drag'
import { PortalAgentContextMenu, PortalAgentMenu } from './portal-agent-menu'
import { AgentScreenRow } from './portal-agent-screen'
import { formatCollapsedRollupSpoken, PortalCollapsedRollup } from './portal-collapsed-rollup'
import { PortalDisclosure } from './portal-disclosure'
import { resetPortalSidebarFilters } from './portal-filter-menu'
import { PortalHiddenAgents } from './portal-hidden-agents'
import { useCollapsedLiveSummary } from './portal-live-mark'
import { orderPinnedAgents, PortalPinnedAgentTiles } from './portal-pinned-agent-tiles'
import { useRevealWhenSelected } from './portal-reveal'
import { PortalSectionHeader } from './portal-section-header'
import { useAgentOutline, useCaretFlip } from './portal-sidebar-motion'

interface PortalAgentGroupsProps {
  agents: ReturnType<typeof useSimplifiedAgents>
  allSessions: SessionInfo[]
  expanded: Record<string, boolean>
  filtering?: boolean
  hideMessaging?: boolean
  pinnedKeys?: ReadonlySet<string>
  /** Pinned chats whose agent has no visible group in the list, rendered right under the tiles. */
  pinnedUnderTiles?: ReactNode
  onToggle: (id: string, open: boolean) => void
  renderSessions: (sessions: SessionInfo[], agent: SimplifiedAgent) => ReactNode
  /** Whether the backend holds older chats of the agent's that its list pages in: content to fold
   *  even while none of its chats is loaded unpinned (HADESK-268). */
  hasMore?: (agent: SimplifiedAgent) => boolean
  query: string
  pending: string | null
  onOpenAgent: (agent: SimplifiedAgent) => void
  /** New agent for each machine listed, and what starts one. */
  newAgent: NewAgentOffer[]
  onNewAgent: (owner: AgentSettingsOwner) => void
  onResumeSession: (id: string, row?: SessionInfo) => void
  /** Create a new chat as its own tab (classic's occupied-"+" rule; ⌘/⌃-click always). */
  onNewSessionSplit?: NewSessionSplitHandler
  scrollRef: RefObject<HTMLDivElement | null>
}

/** The card's New chat "+". The tab it stacks waits on session.create, so while that is pending it
 *  shows a spinner: a slow gateway must not read as a dead click (a repeat click joins the pending
 *  tab, never a twin). */
function AgentNewChatButton({ agent, ...props }: ComponentProps<typeof Button> & { agent: SimplifiedAgent }) {
  const creating = useStore($pendingNewSessionTabs).has(newSessionTabKey(newSessionSplitTarget(agent)))

  // `props` carries the Tip trigger's handlers and ref (asChild).
  return (
    <Button
      {...props}
      aria-busy={creating || undefined}
      className="portal-agent-new"
      data-creating={creating ? '' : undefined}
      size="icon-xs"
      variant="ghost"
    >
      {creating ? <Loader2 aria-hidden className="animate-spin" /> : <Plus aria-hidden />}
    </Button>
  )
}

interface AgentCardProps extends Pick<
  PortalAgentGroupsProps,
  'onNewSessionSplit' | 'onToggle' | 'onOpenAgent' | 'pending'
> {
  agent: SimplifiedAgent
  /** The agent key the focused chat belongs to: each card asks it for itself, so a click
   *  re-renders the card it leaves and the card it lands on, not the whole list. */
  viewedAgentKeyOf: (focused: null | string) => string
  open: boolean
  /** Whether the machine around this agent is open: its outline only shows while the device shows. */
  deviceOpen: boolean
  /** A search holds the card open: its disclosure stands down and records nothing. */
  forcedOpen: boolean
  hidden: boolean
  /** How many chats the agent has, as far as the list knows: the card's second line when no description. */
  chats: AgentChatCount
  /** Number of projects scoped to this agent (0 omits the projects prefix per Figma 1701:9935). */
  projectCount?: number
  /** Whether any of them is in the list under the card: only then is there something to fold. */
  listed: boolean
  collapsedSessions: readonly SessionInfo[]
  /** Reorder state/handlers for this card within its machine (HADESK-226). */
  order: AgentCardOrder
  /** Called only while the card is open: a collapsed card must not build its chats for React to drop. */
  children?: (() => ReactNode) | ReactNode
  /** The floating sessions sheet, built only while this card's sheet is the open one. */
  sheet?: () => ReactNode
}

interface AgentCardOrder {
  /** The run this card reorders within (machine, Bot Mode section, pinned/unpinned). */
  dragScope: string
  moveDownDisabled: boolean
  moveUpDisabled: boolean
  /** Press on the heading: past a few px it lifts the card (pointer-driven, see portal-agent-drag). */
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void
  /** Absent when this machine holds a single agent. */
  onMove?: (delta: -1 | 1) => void
}

/** Custom MIME type keeps the machine reorder from claiming a chat row's drag-to-pin. */
const MACHINE_DRAG_TYPE = 'application/x-hermes-portal-machine'

/** Blink starts a native drag at 3–4px, so a press may become one before the pointer leaves the
 *  button. A drag that never travels further is still the click that folds the machine. */
const MACHINE_CLICK_SLOP = 4

interface MachineDragOrigin {
  dragging: boolean
  machineKey: string
  travelled: number
  x: number
  y: number
}

/** The drop affordance, painted with the sidebar's own focus ring token. */
const DROP_TARGET = [
  'data-[drop-hover=true]:outline-2',
  'data-[drop-hover=true]:-outline-offset-2',
  'data-[drop-hover=true]:outline-sidebar-ring'
].join(' ')

/** A card body is either rendered already or deferred until the card is open. */
function cardBody(children: AgentCardProps['children']): ReactNode {
  return typeof children === 'function' ? children() : children
}

/** The dragged element's dimmed state, so the source card/group reads as lifted. */
const DRAGGING = 'opacity-60'
/** Slim and rows (store/portal-sidebar-style.ts) show an agent's bare chat count ('' for none);
 *  cards keep the sentence, so this is undefined there. */
function useCondensedChatCount(chats: AgentChatCount): string | undefined {
  if (!isCondensedSidebarStyle(useStore($portalSidebarStyle))) {
    return undefined
  }

  return chats.more ? `${chats.value}+` : chats.value ? String(chats.value) : ''
}

/** Most recent non-archived chat title for an agent row's single-line muted preview. */
function latestAgentPreview(sessions: readonly SessionInfo[]): string | undefined {
  for (const row of sessions) {
    if (row.provisional || row.archived) {
      continue
    }

    const title = row.title?.trim()

    if (title) {
      return title
    }
  }

  return undefined
}

/** Keeps heading hover state local so moving across card controls never re-renders expanded sessions. */
function AgentHeading({
  children,
  onPointerCancel,
  onPointerEnter,
  onPointerLeave,
  ref,
  renderRow,
  ...rest
}: Omit<ComponentProps<'div'>, 'children'> & {
  children: ReactNode
  renderRow: (hovered: boolean) => ReactNode
}) {
  const [hovered, setHovered] = useState(false)

  return (
    <div
      {...rest}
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
      ref={ref}
    >
      {renderRow(hovered)}
      {children}
    </div>
  )
}

/** An agent block inside its machine (1250:37611): colour tile, name over a second line, then the
 *  menu and a new chat (hover/focus affordances) and the disclosure, with its chats underneath. */
function AgentCard({
  agent,
  viewedAgentKeyOf,
  open,
  deviceOpen,
  forcedOpen,
  hidden,
  chats,
  projectCount = 0,
  listed,
  collapsedSessions,
  onToggle,
  onOpenAgent,
  onNewSessionSplit,
  pending,
  order,
  children,
  sheet
}: AgentCardProps) {
  const { t } = useI18n()
  const c = useHiddenAgentCopy()
  const selected = useStoreSelector($focusedStoredSessionId, focused => viewedAgentKeyOf(focused) === agentKey(agent))
  const sheetOpen = useStoreSelector($openAgentSheet, key => key === agentKey(agent)) && Boolean(sheet) && !forcedOpen
  const caretRef = useCaretFlip(open || sheetOpen)
  const outlineRef = useAgentOutline(open, deviceOpen)
  const headingRef = useRevealWhenSelected<HTMLDivElement>(selected)
  const hydratingConnections = useStore($hydratingSecondaryConnections)
  const toggleLabel = `${open ? t.common.collapse : t.common.expand}: ${agent.label}`
  const hydrating =
    chats.value === 0 && !chats.more && Boolean(agent.connectionId && hydratingConnections.has(agent.connectionId))
  const collapsedLive = useCollapsedLiveSummary(open, collapsedSessions)
  const hasUnreadChat = useStoreSelector($sessionDotStateById, byId =>
    collapsedSessions.some(row => !row.archived && byId[row.id] === 'unread')
  )
  const previewText = !open ? latestAgentPreview(collapsedSessions) : undefined
  const twoLines = Boolean(previewText || agentTitleLabel(agent.label))
  const lifted = usePortalAgentDragSource('agent', agentKey(agent))
  const dropIndicator = usePortalAgentDropIndicator(agentKey(agent))
  const rollupSpoken = formatCollapsedRollupSpoken(collapsedLive.summary, t.sidebar.row)
  const collapsedRollup = collapsedLive.summary.dominant ? (
    <PortalCollapsedRollup
      align="start"
      className="portal-collapsed-rollup--agent"
      slotKey={`agent:${agentKey(agent)}`}
      summary={collapsedLive.summary}
    />
  ) : undefined

  const chatSummary = chats.more
    ? t.simplifiedAgents.chatCountAtLeast(chats.value)
    : chats.value
      ? t.simplifiedAgents.chatCount(chats.value)
      : hydrating
        ? t.common.loading
        : t.simplifiedAgents.noChats
  const summary =
    projectCount > 0 ? `${projectCount === 1 ? '1 project' : `${projectCount} projects`} · ${chatSummary}` : chatSummary
  const bareCount = useCondensedChatCount(chats)
  const headerItems = useContributions(SIDEBAR_PROFILE_GROUP_HEADER_AREA)
  // The disclosure is offered only when folding would hide something: chats or plugin chrome.
  const foldable = listed || headerItems.length > 0

  const startNewChat = (event?: { ctrlKey?: boolean; metaKey?: boolean }) => {
    clearPendingPortalProjectNewChat()
    recordAction('session.new', 'click')
    recordIaAction('ia.new_session.agent_row')

    // Classic's rule: once main holds a chat, the card's "+" stacks a fresh tab
    // instead of replacing it; ⌘/⌃-click always stacks (HADESK-437).
    if (newChatOpensNewTab(event) && onNewSessionSplit) {
      onNewSessionSplit('center', newSessionSplitTarget(agent))

      return
    }

    startSimplifiedAgentSession(agent)
  }

  return (
    <div
      aria-current={selected ? 'true' : undefined}
      aria-label={qualifiedAgentLabel(agent.label, agent.gateway)}
      data-agent-drag-key={agentKey(agent)}
      data-agent-drag-scope={order.dragScope}
      data-drop-indicator={dropIndicator ?? undefined}
      data-sheet-open={sheetOpen ? 'true' : undefined}
      data-slot="agent-group"
      role="group"
    >
      <PortalAgentContextMenu
        agent={agent}
        hidden={hidden}
        moveDownDisabled={order.moveDownDisabled}
        moveUpDisabled={order.moveUpDisabled}
        onMove={order.onMove}
        onNewChat={() => startNewChat()}
        onOpen={() => onOpenAgent(agent)}
        pending={pending !== null}
      >
        <AgentHeading
          className={cn(lifted && DRAGGING)}
          data-active-agent={selected ? '' : undefined}
          data-drag-source={lifted ? 'true' : undefined}
          data-has-preview={twoLines ? 'true' : undefined}
          data-slot="agent-heading"
          data-working={collapsedLive.workingAttr}
          onClick={event => {
            // The row itself opens the agent's chat; it also raises the sessions sheet.
            if (!forcedOpen && sheet && (event.target as Element).closest('.portal-agent-chat')) {
              toggleAgentSheet(agentKey(agent))
            }
          }}
          onContextMenu={event => event.stopPropagation()}
          onPointerDown={order.onPointerDown}
          ref={headingRef}
          renderRow={hovered => (
            <>
              <svg aria-hidden="true" className="portal-agent-outline">
                <rect pathLength={1} ref={outlineRef} rx={9} ry={9} />
              </svg>
              <SimplifiedBotChatRow
                agent={agent}
                ariaLabel={rollupSpoken ? `${agent.label}, ${rollupSpoken}` : undefined}
                count={bareCount}
                fallbackSummary={summary}
                hovered={hovered}
                preview={previewText}
                summary={collapsedRollup}
                working={collapsedLive.workingAttr === 'true'}
              />
            </>
          )}
        >
          {hasUnreadChat && <span aria-hidden className="portal-agent-unread-dot" data-slot="agent-unread-dot" />}
          <PortalAgentMenu
            agent={agent}
            hidden={hidden}
            moveDownDisabled={order.moveDownDisabled}
            moveUpDisabled={order.moveUpDisabled}
            onMove={order.onMove}
            onNewChat={() => startNewChat()}
            onOpen={() => onOpenAgent(agent)}
            pending={pending !== null}
          />
          <Tip label={c.newChat}>
            <AgentNewChatButton
              agent={agent}
              aria-label={`${c.newChat}: ${agent.label}`}
              onClick={startNewChat}
              onPointerDown={
                onNewSessionSplit
                  ? event => {
                      // Agent's New chat is a drag source too (HADESK-418): drop it on a chat
                      // zone's strip/edge/center to create that agent's chat exactly there. The
                      // drag session owns the gesture — a sub-threshold release stays the click
                      // above, and an engaged drag suppresses that click so it never
                      // double-creates. The create callback clears the armed project itself
                      // (the suppressed click can't).
                      const target = newSessionSplitTarget(agent)

                      startNewSessionDrag(
                        placement => {
                          clearPendingPortalProjectNewChat()
                          onNewSessionSplit(placement.dir, {
                            anchor: placement.anchor,
                            before: placement.before,
                            ...target
                          })
                        },
                        event,
                        { label: agent.label, ...target }
                      )
                    }
                  : undefined
              }
            />
          </Tip>
          {foldable && (
            <SearchHeldTip held={forcedOpen} label={toggleLabel} reason={t.simplifiedAgents.clearSearchToCollapse}>
              {reasonId => (
                <Button
                  aria-describedby={reasonId}
                  aria-expanded={open || sheetOpen}
                  aria-label={toggleLabel}
                  className="portal-agent-collapse"
                  disabled={forcedOpen}
                  onClick={() => {
                    if (sheet && !forcedOpen) {
                      toggleAgentSheet(agentKey(agent))

                      return
                    }

                    recordIaAction(open ? 'ia.section.agent_collapsed' : 'ia.section.agent_expanded')
                    onToggle(agentKey(agent), open)
                  }}
                  size="icon-xs"
                  variant="ghost"
                >
                  <span className="portal-caret-flip" ref={caretRef}>
                    <ChevronDown aria-hidden />
                  </span>
                </Button>
              )}
            </SearchHeldTip>
          )}
        </AgentHeading>
      </PortalAgentContextMenu>
      <PortalDisclosure className="portal-agent-body-clip" open={open} ownerSelector=".portal-agent-collapse">
        {() => (
          <>
            <ProfileGroupHeaderSlot
              className="portal-agent-header-slot"
              connectionId={agent.connectionId}
              profile={agent.profile}
            />
            {cardBody(children)}
          </>
        )}
      </PortalDisclosure>
      {sheetOpen && sheet?.()}
    </div>
  )
}

/** The agent the focused chat belongs to: its tile's owner, else its row's, else the active one. */
function viewedAgentKey(input: {
  activeConnection: ReturnType<typeof $activeConnectionId.get>
  activeProfile: ReturnType<typeof $activeGatewayProfile.get>
  allSessions: SessionInfo[]
  focused: null | string
  owner: null | string
  tiles: ReturnType<typeof $sessionTiles.get>
}): string {
  const { focused } = input
  const viewedOwner = focused
    ? (tileOwnerRoute(input.tiles, input.allSessions, focused) ?? knownSessionOwner(input.allSessions, focused))
    : undefined

  const viewedProfile =
    typeof viewedOwner === 'string'
      ? viewedOwner
      : viewedOwner?.targetProfile || viewedOwner?.profile || input.activeProfile

  const viewedConnection =
    viewedOwner && typeof viewedOwner === 'object' ? viewedOwner.connectionId : (input.activeConnection ?? input.owner)

  return agentSidebarKey({ connectionId: viewedConnection, profile: viewedProfile })
}

/** Listed agents per machine: hidden agents are not listed, so they do not count (HADESK-435). */
function countListedAgents(agents: SimplifiedAgent[], hidden: ReadonlySet<string>) {
  const counts = new Map<string, number>()

  for (const agent of agents) {
    if (!hidden.has(agentKey(agent))) {
      const machineKey = machineOrderKey(agent.connectionId)
      counts.set(machineKey, (counts.get(machineKey) ?? 0) + 1)
    }
  }

  return counts
}

/** Whether a search keeps an agent listed: by its name, or by a chat of its that matched. */
export const agentMatches = (list: PortalAgentGroupsProps['agents'], agent: SimplifiedAgent, query: string) =>
  (list.sessionsByAgent.get(agentKey(agent))?.length ?? 0) > 0 ||
  agent.label.toLowerCase().includes(query.trim().toLowerCase())

/** Where a reorder writes: the run's machine record and its visible keys, per agent key. */
interface AgentRun {
  keys: string[]
  machineKey: string
}

function moveAgentInMachine(machineKey: string, visibleKeys: string[], agent: SimplifiedAgent, delta: -1 | 1) {
  const next = moveAgentOrder(machineKey, visibleKeys, agentKey(agent), delta)

  if (next !== visibleKeys) {
    persistAgentOrder(machineKey, visibleKeys, next)
  }
}

interface MachineGroup {
  agents: SimplifiedAgent[]
  connectionId: null | string
  /** Every agent the roster puts on the machine, before search/filter narrowing. */
  total: number
  /** The machine's agents the user has not hidden. */
  visible: number
}

/** Group the roster on its machines, narrowed by the active search or status/archive filter, and
 *  keep a row for every saved machine the roster lists no agent for (`profiles: null`). */
function buildMachineGroups(
  agentList: PortalAgentGroupsProps['agents'],
  {
    filtering,
    hidden,
    offers,
    query
  }: { filtering: boolean; hidden: ReadonlySet<string>; offers: NewAgentOffer[]; query: string }
): Map<string, MachineGroup> {
  const groups = new Map<string, MachineGroup>()

  for (const agent of agentList.agents) {
    const key = machineOrderKey(agent.connectionId)
    const entry = groups.get(key) ?? { agents: [], connectionId: agent.connectionId, total: 0, visible: 0 }

    if (entry.connectionId === null && agent.connectionId !== null) {
      entry.connectionId = agent.connectionId
    }

    entry.total += 1

    const hiddenAgent = hidden.has(agentKey(agent))

    if (!hiddenAgent) {
      entry.visible += 1
    }

    const keep = query
      ? agentMatches(agentList, agent, query)
      : filtering
        ? !hiddenAgent && (agentList.sessionsByAgent.get(agentKey(agent))?.length ?? 0) > 0
        : !hiddenAgent

    if (keep) {
      entry.agents.push(agent)
    }

    groups.set(key, entry)
  }

  for (const offer of offers) {
    const key = machineOrderKey(offer.connectionId)

    if (!groups.has(key)) {
      groups.set(key, { agents: [], connectionId: offer.connectionId, total: 0, visible: 0 })
    }
  }

  return groups
}

/** Sort each machine's agents pinned-first and return the pinned agent keys. */
function sortPinnedGroups(
  groups: Map<string, MachineGroup>,
  roster: RosterRow[],
  botMeta: BotMetaSnapshot
): Set<string> {
  const pinned = new Set<string>()

  for (const { agents: group } of groups.values()) {
    if (group.length > 1) {
      // Resolve the same owner (including aliases) as the menu that writes the pin.
      for (const agent of group) {
        if (isBotPinned(screenBotOwnFirst(agentOwner(agent), roster), botMeta)) {
          pinned.add(agentKey(agent))
        }
      }

      group.sort((a, b) => Number(pinned.has(agentKey(b))) - Number(pinned.has(agentKey(a))))
    }
  }

  return pinned
}

/** Reorder/move wiring for one agent card; only the visible siblings of its own machine (and Bot Mode
 *  section / pinned run, `scope`) are reordered. The press lifts the card; the drop itself is resolved
 *  by the list (`runs` tells it where each card's run persists). */
function agentOrderFor(
  runs: Map<string, AgentRun>,
  onPress: (event: PointerEvent<HTMLElement>, source: PortalAgentDragSource) => void,
  machineKey: string,
  siblings: SimplifiedAgent[],
  agent: SimplifiedAgent,
  scope: string,
  pinnedAgents: ReadonlySet<string>,
  sectionId?: null | string
): AgentCardOrder {
  const key = agentKey(agent)
  const isPinned = pinnedAgents.has(key)
  const group = siblings.filter(sibling => pinnedAgents.has(agentKey(sibling)) === isPinned)
  const runScope = `${scope}:${isPinned ? 'pinned' : 'unpinned'}`
  const keys = group.map(agentKey)
  const index = keys.indexOf(key)

  runs.set(key, { keys, machineKey })

  return {
    dragScope: runScope,
    moveDownDisabled: index >= keys.length - 1,
    moveUpDisabled: index <= 0,
    onPointerDown: event =>
      onPress(event, {
        connectionId: agent.connectionId,
        key,
        kind: 'agent',
        label: agent.label,
        machineKey,
        ownerKey: agentSidebarKey(agentOwner(agent)),
        profile: agent.profile,
        scope: runScope,
        sectionId
      }),
    onMove: group.length > 1 ? delta => moveAgentInMachine(machineKey, keys, agent, delta) : undefined
  }
}

export function PortalAgentGroups(props: PortalAgentGroupsProps) {
  const { t } = useI18n()
  const botMode = useBotModeLoaded()
  const b = useBots()
  const sectionsOf = useAgentSections()
  const botMeta = useStore($botMeta)
  const roster = useStore($lastRoster)
  const hidden = new Set(useStore($hiddenSidebarAgents))
  const allProjects = useStore($portalAgentProjects)
  const activeConnection = useStore($activeConnectionId)
  const activeProfile = useStore($activeGatewayProfile)
  const { agents, sessionsByAgent, owner } = props.agents
  const tiles = useStore($sessionTiles)
  const truncated = useStore($sessionProfilesTruncated)
  const usage = useStore($sessionProfilesUsage)
  const machineOrder = useStore($portalMachineOrder)
  const query = props.query.trim().toLowerCase()
  const chatsOf = (agent: SimplifiedAgent) => sessionsByAgent.get(agentKey(agent)) ?? []
  // A card states its chats, never its open unsent drafts: those are views of a
  // draft tab, so counting one would make an agent with no history read "1 chat".
  const storedChatsOf = (agent: SimplifiedAgent) => chatsOf(agent).filter(row => !row.provisional)
  const [armedMachine, setArmedMachine] = useState<null | string>(null)
  const machineDragOrigin = useRef<MachineDragOrigin | null>(null)
  const [dragMachine, setDragMachine] = useState<null | string>(null)
  const [dragOverMachine, setDragOverMachine] = useState<null | string>(null)
  const unpinHover = useStoreSelector($portalAgentDrag, drag => drag?.target?.kind === 'list')
  const genericPinned = useStore($portalPinnedAgents)
  const runs = new Map<string, AgentRun>()
  const runsRef = useRef(runs)
  runsRef.current = runs
  // The tiles' order as drawn, so a drop between two tiles lands exactly there.
  const tileOrder = orderPinnedAgents(agents, genericPinned, roster, botMeta, query).map(agent =>
    agentSidebarKey(agentOwner(agent))
  )

  /** Pin `ownerKey` among the tiles, before `beforeOwnerKey` (or last). A tile dropped among its
   *  siblings is the same write: it reorders. */
  const pinAt = (source: PortalAgentDragSource, beforeOwnerKey: null | string) => {
    const agent = agents.find(item => agentSidebarKey(agentOwner(item)) === source.ownerKey)

    if (!agent) {
      return
    }

    if (source.kind === 'agent' && beforeOwnerKey === null) {
      setPortalAgentPinned(agentOwner(agent), true)

      return
    }

    const order = tileOrder.filter(key => key !== source.ownerKey)
    const index = beforeOwnerKey ? order.indexOf(beforeOwnerKey) : -1

    if (index === -1) {
      order.push(source.ownerKey)
    } else {
      order.splice(index, 0, source.ownerKey)
    }

    const current = $portalPinnedAgents.get()
    const next = [...order, ...current.filter(key => !order.includes(key))]

    if (next.length !== current.length || next.some((key, i) => key !== current[i])) {
      $portalPinnedAgents.set(next)
    }
  }

  const unpinAgentByOwnerKey = (ownerKey: string) => {
    const agent = agents.find(item => agentSidebarKey(agentOwner(item)) === ownerKey)
    const owner = agent
      ? agentOwner(agent)
      : (() => {
          try {
            const parsed = JSON.parse(ownerKey) as [string | null, string]
            return { connectionId: parsed[0] ?? null, profile: parsed[1] || 'default' }
          } catch {
            return null
          }
        })()

    if (!owner) {
      return
    }

    setPortalAgentPinned(owner, false)

    if (botMode) {
      const bot = screenBotOwnFirst(owner, roster)

      if (isBotPinned(bot, botMeta)) {
        void ensureBotMetadata(bot)
          .then(() => saveBotMeta(bot, { pinned: false }))
          .catch(() => undefined)
      }
    }
  }

  const dropAgent = (source: PortalAgentDragSource, target: PortalAgentDropTarget) => {
    if (target.kind === 'tiles') {
      pinAt(source, target.beforeOwnerKey)

      return
    }

    if (target.kind === 'list') {
      if (source.kind === 'tile') {
        unpinAgentByOwnerKey(source.ownerKey)
      }

      return
    }

    if (target.kind === 'section-order') {
      if (source.kind === 'section') {
        placeBotSection(source.key, target.sectionId, target.position)
      }

      return
    }

    if (target.kind === 'section') {
      const agent = source.kind === 'agent' ? agents.find(item => agentKey(item) === source.key) : undefined

      if (agent) {
        void moveBotsToSection([agentRosterRow(agent, roster, owner)], target.sectionId)
      }

      return
    }

    const run = source.kind === 'agent' ? runsRef.current.get(target.key) : undefined

    if (!run?.keys.includes(source.key)) {
      return
    }

    const next = insertKeyAt(run.keys, source.key, target.key, target.position)

    if (next !== run.keys) {
      persistAgentOrder(run.machineKey, run.keys, next)
    }
  }

  const pressAgent = (event: PointerEvent<HTMLElement>, source: PortalAgentDragSource) =>
    beginPortalAgentPress(event, source, dropAgent)

  // A release or cancel outside the row must still disarm it, or the next press would start a drag.
  useEffect(() => {
    if (!armedMachine) {
      return
    }

    const disarmed = () => {
      // A native drag owns the gesture until dragend; only a press that stayed a press winds down.
      if (!machineDragOrigin.current?.dragging) {
        setArmedMachine(null)
      }
    }

    window.addEventListener('pointercancel', disarmed)
    window.addEventListener('pointerup', disarmed)

    return () => {
      window.removeEventListener('pointercancel', disarmed)
      window.removeEventListener('pointerup', disarmed)
    }
  }, [armedMachine])

  // The page flags and counts are keyed by profile alone and come from the machine the list was read
  // from: they say nothing about a same-named profile on another machine.
  const chatCountOf = (agent: SimplifiedAgent) => {
    // While a search or filter narrows the list, the card states what matched — never the backend's
    // total for the profile, which would promise chats the list is not showing.
    if (query || props.filtering || props.hideMessaging) {
      return { more: false, value: storedChatsOf(agent).length }
    }

    const profile = agent.targetProfile || agent.profile
    const listed = machineOrderKey(agent.connectionId) === machineOrderKey(owner)

    return agentChatCount(
      storedChatsOf(agent).length,
      listed && Boolean(truncated[profile]),
      listed ? usage[profile]?.sessions : undefined
    )
  }

  const viewedAgentKeyOf = (focused: null | string) =>
    viewedAgentKey({ activeConnection, activeProfile, allSessions: props.allSessions, focused, owner, tiles })

  const isHidden = (agent: SimplifiedAgent) => hidden.has(agentKey(agent))

  const hiddenAgents = agents.filter(isHidden)

  // The collapsed row counts the machine's listed agents, never their chats.
  const listedAgentCounts = countListedAgents(agents, hidden)

  // Group by canonical machine key so `null` and `'local'` never split "This device" into two
  // headings or remount the card tree when the local owner settles.
  const groups = buildMachineGroups(props.agents, {
    hidden,
    filtering: Boolean(props.filtering),
    offers: props.newAgent,
    query
  })

  const pinnedAgents = new Set(useStore($portalPinnedAgents))

  if (botMode) {
    for (const key of sortPinnedGroups(groups, roster, botMeta)) {
      pinnedAgents.add(key)
    }
  }

  // The hook already ordered agent machines; sorting here places a saved machine with no agent in
  // its persisted slot too, so drag reorder and Move up / Move down agree with the rendered list.
  const machineLabels = new Map(props.newAgent.map(offer => [machineOrderKey(offer.connectionId), offer.label]))
  const orderedGroups = [...groups].sort(([aKey, a], [bKey, b]) =>
    compareMachineOrder(machineOrder, aKey, bKey, machineLabels.get(aKey) ?? aKey, machineLabels.get(bKey) ?? bKey)
  )

  // A machine keeps its row when it has agents to show, is a saved machine with none (an
  // unreachable remote), or a status/archive filter narrowed it to no chats — never when the user
  // hid its every agent (Hidden agents below the list is the way back), and never for a search,
  // which draws only the machines that matched.
  const machineKeys = orderedGroups
    .filter(
      ([, entry]) =>
        entry.agents.length > 0 || (!query && (entry.total === 0 || (Boolean(props.filtering) && entry.visible > 0)))
    )
    .map(([key]) => key)
  const shownMachines = new Set(machineKeys)

  const moveMachine = (machineKey: string, delta: -1 | 1) => {
    const next = moveMachineOrder(machineKeys, machineKey, delta)

    if (next !== machineKeys) {
      persistMachineOrder(machineKeys, next)
    }
  }

  const renderCard = (
    agent: SimplifiedAgent,
    machineKey: string,
    siblings: SimplifiedAgent[],
    scope: string,
    deviceOpen: boolean,
    sectionId?: null | string
  ) => {
    const collapsedSessions = chatsOf(agent)

    return (
      <AgentCard
        agent={agent}
        chats={chatCountOf(agent)}
        children={() => (
          <>
            {/* Each row reads its agent's screen once: only for the machine the list was read from. */}
            {botMode && machineOrderKey(agent.connectionId) === machineOrderKey(owner) && (
              <AgentScreenRow agent={agent} />
            )}
            {props.renderSessions(chatsOf(agent), agent)}
          </>
        )}
        collapsedSessions={collapsedSessions}
        deviceOpen={deviceOpen}
        forcedOpen={Boolean(query)}
        hidden={isHidden(agent)}
        key={agentRowKey(agent)}
        listed={
          collapsedSessions.length > 0 ||
          Boolean(props.hasMore?.(agent)) ||
          (!props.filtering &&
            activePortalProjects(agentPortalProjectsFor(allProjects, agentOwner(agent)).projects).length > 0)
        }
        onNewSessionSplit={props.onNewSessionSplit}
        onOpenAgent={props.onOpenAgent}
        onToggle={props.onToggle}
        // Bot Mode lists a bot's chats in its floating sheet, never inline: the roster stays one row
        // per bot. A search still opens every card inline so its hits show in place.
        open={Boolean(query) || (!botMode && (props.expanded[agentKey(agent)] ?? true))}
        order={agentOrderFor(runs, pressAgent, machineKey, siblings, agent, scope, pinnedAgents, sectionId)}
        pending={props.pending}
        projectCount={
          props.filtering
            ? 0
            : activePortalProjects(agentPortalProjectsFor(allProjects, agentOwner(agent)).projects).length
        }
        sheet={
          botMode
            ? () => (
                <AgentSessionsSheet
                  agent={agent}
                  header={
                    // Each row reads its agent's screen once: only for the machine the list was read from.
                    botMode && machineOrderKey(agent.connectionId) === machineOrderKey(owner) ? (
                      <AgentScreenRow agent={agent} />
                    ) : undefined
                  }
                  owner={owner}
                  renderSessions={props.renderSessions}
                  sessions={collapsedSessions}
                />
              )
            : undefined
        }
        viewedAgentKeyOf={viewedAgentKeyOf}
      />
    )
  }

  // Bot Mode sections group the cards INSIDE each machine, as the classic Bots pane nests them under
  // its gateway headings. A machine none of whose agents is filed stays a plain list: one lone
  // "Unassigned" heading there would say nothing.
  const renderMachineAgents = (
    connectionId: null | string,
    machineKey: string,
    group: SimplifiedAgent[],
    deviceOpen: boolean
  ) => {
    const visibleGroup = group
    const blocks = sectionsOf?.(visibleGroup).filter(block => block.rows.length > 0)

    if (!blocks?.some(block => block.id)) {
      return visibleGroup.map(agent => renderCard(agent, machineKey, visibleGroup, machineKey, deviceOpen))
    }

    return blocks.map(block => {
      const id = JSON.stringify(['section', connectionId, block.id])
      const open = Boolean(query) || (props.expanded[id] ?? true)
      const label = block.name || b.sections.unassigned

      return (
        <PortalAgentSection
          key={block.key}
          label={label}
          machineKey={machineKey}
          // Unassigned is always drawn last: only a named section's heading lifts the group.
          onHeadingPointerDown={
            block.id && !query
              ? event =>
                  pressAgent(event, {
                    connectionId,
                    key: block.id!,
                    kind: 'section',
                    label,
                    ownerKey: '',
                    profile: '',
                    scope: machineKey
                  })
              : undefined
          }
          open={open}
          sectionId={block.id}
        >
          <PortalSectionHeader
            count={block.rows.length}
            label={label}
            onToggle={query ? undefined : () => props.onToggle(id, open)}
            open={open}
          />
          {open &&
            block.rows.map(agent =>
              renderCard(agent, machineKey, block.rows, `${machineKey}:${block.key}`, deviceOpen, block.id)
            )}
        </PortalAgentSection>
      )
    })
  }

  return (
    <>
      <FadeScroll className="portal-section-scroll" maxHeight="none" ref={props.scrollRef}>
        <PortalPinnedAgentTiles
          agents={props.agents.agents}
          isViewed={(focused, agent) => viewedAgentKeyOf(focused) === agentKey(agent)}
          onOpen={agent => openSimplifiedAgentChat(agent, { botMode, roster })}
          onOpenSettings={props.onOpenAgent}
          onTilePointerDown={(event, agent) =>
            pressAgent(event, {
              connectionId: agent.connectionId,
              key: agentKey(agent),
              kind: 'tile',
              label: agent.label,
              ownerKey: agentSidebarKey(agentOwner(agent)),
              profile: agent.profile
            })
          }
          query={query}
        />
        {props.pinnedUnderTiles}
        <div
          className="portal-agent-groups-list"
          data-slot="agent-groups-list"
          data-unpin-hover={unpinHover ? 'true' : undefined}
        >
          {orderedGroups.map(([machineKey, { connectionId, agents: group, total }]) => {
            // All-hidden machines, and machines a search matched nothing on, keep no orphan heading:
            // Hidden agents below the list (or clearing search) is the way back.
            if (!shownMachines.has(machineKey)) {
              return null
            }

            const gatewayId = JSON.stringify(['gateway', machineKey])
            const legacyLocalId = machineKey === 'local' ? JSON.stringify(['gateway', null]) : null
            const expandedOpen =
              props.expanded[gatewayId] ?? (legacyLocalId ? props.expanded[legacyLocalId] : undefined)
            const open = Boolean(query) || (expandedOpen ?? true)
            const machine = props.newAgent.find(offer => machineOrderKey(offer.connectionId) === machineKey)!
            const machineIndex = machineKeys.indexOf(machineKey)
            const machineDragging = dragMachine === machineKey
            const machineDropHover = dragOverMachine === machineKey && !machineDragging

            return (
              <div
                className={cn(DROP_TARGET, machineDragging && DRAGGING)}
                data-drop-hover={machineDropHover ? 'true' : undefined}
                data-open={open}
                data-slot="gateway-group"
                draggable={armedMachine === machineKey}
                key={JSON.stringify(['gateway', machineKey])}
                onDragEnd={() => {
                  const origin = machineDragOrigin.current
                  const foldsRow = !query && Boolean(origin?.dragging && origin.travelled <= MACHINE_CLICK_SLOP)

                  machineDragOrigin.current = null
                  setArmedMachine(null)
                  setDragMachine(null)
                  setDragOverMachine(null)

                  // Blink may turn a click's jitter into a drag; that drag ending in place is the click.
                  if (foldsRow) {
                    props.onToggle(gatewayId, open)
                  }
                }}
                onDragLeave={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setDragOverMachine(current => (current === machineKey ? null : current))
                  }
                }}
                onDragOver={event => {
                  if (!event.dataTransfer.types.includes(MACHINE_DRAG_TYPE) || machineDragging) {
                    return
                  }

                  event.preventDefault()
                  setDragOverMachine(machineKey)
                }}
                onDragStart={event => {
                  const origin = machineDragOrigin.current

                  if (armedMachine !== machineKey || !origin || origin.machineKey !== machineKey) {
                    return
                  }

                  origin.dragging = true

                  if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
                    origin.travelled = Math.max(
                      origin.travelled,
                      Math.hypot(event.clientX - origin.x, event.clientY - origin.y)
                    )
                  }
                  event.stopPropagation()
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(MACHINE_DRAG_TYPE, machineKey)
                  setDragMachine(machineKey)
                }}
                onDrop={event => {
                  if (!event.dataTransfer.types.includes(MACHINE_DRAG_TYPE) || !dragMachine) {
                    return
                  }

                  event.preventDefault()
                  event.stopPropagation()

                  const next = reorderMachineList(machineKeys, dragMachine, machineKey)

                  if (next !== machineKeys) {
                    persistMachineOrder(machineKeys, next)
                  }

                  // A completed drop is a reorder, never the row's fold.
                  machineDragOrigin.current = null
                  setDragMachine(null)
                  setDragOverMachine(null)
                }}
                // Native drag starts only from the machine's own name row: a press anywhere else (an
                // agent card, its chats) stays theirs, and a plain click on the row still folds it.
                onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
                  if (event.button !== 0 || !(event.target as HTMLElement).closest('.portal-machine-row')) {
                    machineDragOrigin.current = null
                    setArmedMachine(null)

                    return
                  }

                  machineDragOrigin.current = {
                    dragging: false,
                    machineKey,
                    travelled: 0,
                    x: event.clientX,
                    y: event.clientY
                  }
                  setArmedMachine(machineKey)
                }}
                onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
                  const origin = machineDragOrigin.current

                  if (origin?.machineKey === machineKey && !origin.dragging) {
                    origin.travelled = Math.max(
                      origin.travelled,
                      Math.hypot(event.clientX - origin.x, event.clientY - origin.y)
                    )
                  }
                }}
                onPointerUp={() => {
                  if (machineDragOrigin.current?.dragging) {
                    return
                  }

                  machineDragOrigin.current = null
                  setArmedMachine(current => (current === machineKey ? null : current))
                }}
              >
                <SimplifiedGatewayHeader
                  agentCount={listedAgentCounts.get(machineKey) ?? 0}
                  machine={machine}
                  moveDownDisabled={machineIndex >= machineKeys.length - 1}
                  moveUpDisabled={machineIndex <= 0}
                  onMove={machineKeys.length > 1 ? delta => moveMachine(machineKey, delta) : undefined}
                  onNewAgent={props.onNewAgent}
                  onToggle={query ? undefined : () => props.onToggle(gatewayId, open)}
                  open={open}
                />
                <PortalDisclosure
                  className="portal-machine-agents-clip"
                  open={open}
                  ownerSelector=".portal-machine-row"
                >
                  {() => (
                    <div className="portal-machine-agents">
                      {group.length > 0 ? (
                        renderMachineAgents(connectionId, machineKey, group, open)
                      ) : (
                        <div className="portal-machine-empty" data-slot="gateway-empty">
                          <p className="portal-sidebar-empty">
                            {props.filtering && total > 0 ? t.sidebar.noFilterMatches : t.profiles.noProfiles}
                          </p>
                          {props.filtering && total > 0 && (
                            <Button
                              onClick={() => resetPortalSidebarFilters('click')}
                              size="xs"
                              type="button"
                              variant="ghost"
                            >
                              {t.sidebar.filter.resetToDefaults}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </PortalDisclosure>
              </div>
            )
          })}
        </div>
      </FadeScroll>
      <PortalAgentDragGhost />
      {/* Attention is read only here, and only while some agent is hidden. */}
      {!query && hiddenAgents.length > 0 && (
        <PortalHiddenAgents
          agents={hiddenAgents}
          allAgents={agents}
          allSessions={props.allSessions}
          onResumeSession={props.onResumeSession}
        />
      )}
    </>
  )
}

/** One Bot Mode section inside a machine: the group a heading drag lifts, and a drop target that files a
 *  dragged agent into it. */
function PortalAgentSection({
  children,
  label,
  machineKey,
  onHeadingPointerDown,
  open,
  sectionId
}: {
  children: ReactNode
  label: string
  machineKey: string
  onHeadingPointerDown?: (event: PointerEvent<HTMLElement>) => void
  open: boolean
  sectionId: null | string
}) {
  const dropState = usePortalSectionDropState(sectionId)
  const lifted = useStoreSelector(
    $portalAgentDrag,
    drag => drag?.source.kind === 'section' && drag.source.key === sectionId
  )

  return (
    <div
      aria-label={label}
      className="portal-agent-section"
      data-drag-source={lifted ? 'true' : undefined}
      data-drop-indicator={dropState === 'before' || dropState === 'after' ? dropState : undefined}
      data-drop-into={dropState === 'into' ? 'true' : undefined}
      data-open={open}
      data-section-drop-id={sectionId ?? ''}
      data-section-machine={machineKey}
      onPointerDown={
        onHeadingPointerDown
          ? event => {
              if ((event.target as Element).closest('.portal-section-header')) {
                onHeadingPointerDown(event)
              }
            }
          : undefined
      }
      role="group"
    >
      {children}
    </div>
  )
}
