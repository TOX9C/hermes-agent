import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { RowButton } from '@/components/ui/row-button'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { useStoreSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import { $lastRoster } from '@/plugins/hermes-bots/data'
import { $sessionDotStateById, showsRunningArc } from '@/store/session-dot-state'
import { $archivedSessions, $archivedSessionsLoading, loadArchivedSessions } from '@/store/sidebar-archive'

import { openSimplifiedAgentChat, simplifiedAgentBot } from '../simplified-bot-chat-row'
import { agentKey, sessionAgentKey, type SimplifiedAgent } from '../use-simplified-agents'

/** The one agent whose sessions sheet is open, by `agentKey`. One sheet at a time: opening another
 *  agent's moves it there. */
export const $openAgentSheet = atom<null | string>(null)

export function toggleAgentSheet(key: string): void {
  $openAgentSheet.set($openAgentSheet.get() === key ? null : key)
}

export function closeAgentSheet(): void {
  $openAgentSheet.set(null)
}

/** The dock the open sheet renders into: the sidebar mounts one, at the foot of its list. */
const $sheetDock = atom<HTMLElement | null>(null)

const setSheetDock = (element: HTMLElement | null): void => $sheetDock.set(element)

/** A zero-height slot the sheet rises from. Whatever the sidebar places after it stays uncovered. */
export function AgentSheetDock() {
  return <div className="portal-agent-sheet-dock" data-slot="agent-sheet-dock" ref={setSheetDock} />
}

/** The agent's own ongoing chat, the one a click on the agent opens. Hermes hides it from every
 *  session list, so without this row the sheet read "No chats yet" beside an open conversation. */
function MainChatRow({ agent }: { agent: SimplifiedAgent }) {
  const { t } = useI18n()

  return (
    <RowButton
      className="portal-agent-sheet-main"
      onClick={() => {
        openSimplifiedAgentChat(agent, { botMode: true, roster: $lastRoster.get() })
        closeAgentSheet()
      }}
    >
      {t.simplifiedAgents.mainChat}
    </RowButton>
  )
}

type SheetPage = 'archived' | 'sessions'

const PAGES: readonly SheetPage[] = ['sessions', 'archived']

interface AgentSessionsSheetProps {
  agent: SimplifiedAgent
  /** The machine the sidebar's list was read from: archived rows map to agents through it. */
  owner: null | string
  sessions: readonly SessionInfo[]
  /** Chrome the card used to show above its chats (the agent's screen, plugin header items). */
  header?: ReactNode
  renderSessions: (sessions: SessionInfo[], agent: SimplifiedAgent) => ReactNode
}

/** A frosted sheet that rises from the foot of the sidebar and lists one agent's chats in two
 *  swipeable pages: live and previous sessions, then archived ones. It floats over the roster
 *  instead of pushing it around, so the roster itself stays one clean row per agent. */
export function AgentSessionsSheet({ agent, owner, sessions, header, renderSessions }: AgentSessionsSheetProps) {
  const { t } = useI18n()
  const dock = useStore($sheetDock)
  const pagesRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<SheetPage>('sessions')
  const archivedAll = useStore($archivedSessions)
  const key = agentKey(agent)
  const roster = useStore($lastRoster)
  const hasMainChat = Boolean(simplifiedAgentBot(agent, roster).canonical_session)
  const live = sessions.filter(row => !row.archived)
  const running = useStoreSelector($sessionDotStateById, byId =>
    live.reduce((count, row) => {
      const state = byId[row.id]

      return state !== undefined && showsRunningArc(state) ? count + 1 : count
    }, 0)
  )
  const archived = useMemo(
    () => archivedAll.filter(row => sessionAgentKey(row, owner) === key),
    [archivedAll, owner, key]
  )

  useEffect(() => {
    // The archive loads on demand (the Archived filter); the sheet's second page is such a demand.
    if ($archivedSessions.get().length === 0 && !$archivedSessionsLoading.get()) {
      void loadArchivedSessions()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A menu open over the sheet takes the first Escape for itself.
      if (event.key === 'Escape' && !event.defaultPrevented) {
        closeAgentSheet()
      }
    }

    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null

      // The open card toggles the sheet itself; any other press outside dismisses it.
      if (target && !target.closest('[data-sheet-open], [role="menu"], [role="dialog"]')) {
        closeAgentSheet()
      }
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer, true)

    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  const goTo = (next: SheetPage) => {
    const el = pagesRef.current

    if (el) {
      el.scrollTo({ left: PAGES.indexOf(next) * el.clientWidth })
    }

    setPage(next)
  }

  const labels: Record<SheetPage, string> = {
    sessions: 'Sessions',
    archived: archived.length > 0 ? `${t.sidebar.filter.archived} · ${archived.length}` : t.sidebar.filter.archived
  }

  if (!dock) {
    return null
  }

  return createPortal(
    <div
      aria-label={`${agent.label} sessions`}
      className="portal-agent-sheet"
      data-slot="agent-sessions-sheet"
      onClick={event => {
        // Picking a chat is the sheet's job done.
        if ((event.target as Element).closest('[data-session-key]')) {
          closeAgentSheet()
        }
      }}
      role="dialog"
    >
      <p className="portal-agent-sheet-title">{agent.label}</p>
      <div aria-label={`${agent.label} session pages`} className="portal-agent-sheet-tabs" role="tablist">
        <span
          aria-hidden
          className="portal-agent-sheet-thumb"
          style={{ transform: `translateX(${PAGES.indexOf(page) * 100}%)` }}
        />
        {PAGES.map(id => (
          <button
            aria-selected={page === id}
            className={cn('portal-agent-sheet-tab', page === id && 'is-active')}
            key={id}
            onClick={() => goTo(id)}
            role="tab"
            type="button"
          >
            {labels[id]}
            {id === 'sessions' && running > 0 && (
              <span aria-label={`${running} running`} className="portal-agent-sheet-running" role="img">
                {running}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        className="portal-agent-sheet-pages portal-agent-body-clip"
        onScroll={event => {
          const el = event.currentTarget
          const next = PAGES[Math.round(el.scrollLeft / Math.max(1, el.clientWidth))]

          if (next && next !== page) {
            setPage(next)
          }
        }}
        ref={pagesRef}
      >
        <div className="portal-agent-sheet-page" role="tabpanel">
          {header}
          {hasMainChat && <MainChatRow agent={agent} />}
          {live.length > 0 ? (
            renderSessions(live, agent)
          ) : hasMainChat ? null : (
            <p className="portal-agent-sheet-empty">{t.simplifiedAgents.noChats}</p>
          )}
        </div>
        <div className="portal-agent-sheet-page" role="tabpanel">
          {archived.length > 0 ? (
            renderSessions(archived, agent)
          ) : (
            <p className="portal-agent-sheet-empty">No archived sessions</p>
          )}
        </div>
      </div>
    </div>,
    dock
  )
}
