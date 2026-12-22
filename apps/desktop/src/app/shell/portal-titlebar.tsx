import { useStore } from '@nanostores/react'
import { memo, type ReactNode, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { useAgentName } from '@/app/chat/composer/portal/portal-voice-strip'
import {
  $workspaceIsPage,
  AGENTS_ROUTE,
  appViewForPath,
  CONNECTIONS_ROUTE,
  CRON_ROUTE,
  INBOX_ROUTE,
  NEW_CHAT_ROUTE,
  PROFILES_ROUTE,
  routeSessionOwnerFromHash,
  sessionRoute,
  SETTINGS_ROUTE
} from '@/app/routes'
import { findGroupOfPane } from '@/components/pane-shell/tree/model'
import {
  $layoutTree,
  $newSessionTabAction,
  activateTreePane,
  closeTabPane,
  shownPanesInGroup
} from '@/components/pane-shell/tree/store'
import { AgentOrb } from '@/components/ui/agent-orb'
import { Codicon } from '@/components/ui/codicon'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { useContributions } from '@/contrib/react/use-contributions'
import { useI18n } from '@/i18n'
import { getRuntimeI18nLocale } from '@/i18n/runtime'
import { NEW_SESSION_TITLE, sessionTitle as storedSessionTitle } from '@/lib/chat-runtime'
import { triggerHaptic } from '@/lib/haptics'
import { useStoreSelector } from '@/lib/use-session-slice'
import { recordAction } from '@/store/desktop-metrics'
import { $activeProfile } from '@/store/profile'
import { $selectedStoredSessionId, $sessions, sessionMatchesStoredId } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $sessionTiles } from '@/store/session-states'

import { connectionsCopy } from '../capabilities/connectors/redesign/connections-copy'

import { $historyPosition, canGoBack, canGoForward, goBack, historyForward } from './history-position'
import { useSidebarEdges } from './titlebar-controls'

interface WorkspaceTabChrome {
  tabTitle?: () => ReactNode
}

const SESSION_TILE_PREFIX = 'session-tile:'
const GENERIC_TAB_TITLES = new Set(['bot chat', 'chat', 'untitled chat', NEW_SESSION_TITLE.toLowerCase()])

function isMeaningfulTitle(value: string | null | undefined): value is string {
  const trimmed = value?.trim() ?? ''

  return Boolean(trimmed) && !GENERIC_TAB_TITLES.has(trimmed.toLowerCase())
}

function shortAgentName(label: string): string {
  return label.split(' · ', 1)[0]?.trim() || label.trim()
}

interface ResolvedTab {
  active: boolean
  closable: boolean
  connectionId: null | string
  id: string
  profile: null | string
  sessionId: null | string
  title: ReactNode
}

const TitlebarTabLabel = memo(function TitlebarTabLabel({
  connectionId,
  profile,
  rawTitle,
  sessionId
}: {
  connectionId: null | string
  profile: null | string
  rawTitle: ReactNode
  sessionId: null | string
}) {
  const { t } = useI18n()
  const needsSessionLookup = typeof rawTitle === 'string' && !isMeaningfulTitle(rawTitle) && Boolean(sessionId)
  const sessionLabel = useStoreSelector($sessions, sessions => {
    if (!needsSessionLookup || !sessionId) {
      return ''
    }

    const matched = sessions.find(session => sessionMatchesStoredId(session, sessionId))

    return matched ? storedSessionTitle(matched) : ''
  })
  const agentName = useAgentName(profile, connectionId)

  if (typeof rawTitle !== 'string') {
    return rawTitle
  }

  if (isMeaningfulTitle(rawTitle)) {
    return rawTitle.trim()
  }

  if (isMeaningfulTitle(sessionLabel)) {
    return sessionLabel.trim()
  }

  const shortName = shortAgentName(agentName)

  if (shortName) {
    return shortName
  }

  return String(rawTitle).trim() || t.sidebar.sessions
})

const PortalTitlebarTabItem = memo(function PortalTitlebarTabItem({
  active,
  closable,
  closeLabel,
  connectionId,
  id,
  onSelect,
  profile,
  sessionId,
  title
}: {
  active: boolean
  closable: boolean
  closeLabel: string
  connectionId: null | string
  id: string
  onSelect: (paneId: string) => void
  profile: null | string
  sessionId: null | string
  title: ReactNode
}) {
  return (
    <div
      aria-selected={active}
      className="portal-titlebar-tab"
      data-active={active ? 'true' : undefined}
      data-pane-id={id}
      onClick={() => onSelect(id)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(id)
        }
      }}
      role="tab"
      tabIndex={0}
    >
      <AgentOrb
        className="portal-titlebar-tab-avatar"
        connectionId={connectionId}
        profile={profile}
        selected={active}
        size={16}
      />
      <span className="portal-titlebar-tab-title">
        <TitlebarTabLabel connectionId={connectionId} profile={profile} rawTitle={title} sessionId={sessionId} />
      </span>
      {closable && (
        <button
          aria-label={closeLabel}
          className="portal-titlebar-tab-close"
          onClick={event => {
            event.stopPropagation()
            triggerHaptic('tap')
            closeTabPane(id)
          }}
          type="button"
        >
          <Codicon aria-hidden name="close" size="0.75rem" />
        </button>
      )}
    </div>
  )
})

function useTitlebarTabs(): ResolvedTab[] {
  const { t } = useI18n()
  const tree = useStore($layoutTree)
  const panes = useContributions('panes')
  const tiles = useStore($sessionTiles)
  const activeProfile = useStore($activeProfile)
  const selectedStoredSessionId = useStore($selectedStoredSessionId)
  const focusedStoredSessionId = useStore($focusedStoredSessionId)
  const routeOwner = routeSessionOwnerFromHash()
  const zone = tree ? findGroupOfPane(tree, 'workspace') : null
  const shown = zone ? shownPanesInGroup(zone) : ['workspace']
  const activePaneId = zone && shown.includes(zone.active) ? zone.active : (shown[0] ?? 'workspace')
  const closable = shown.length > 1

  const tileBySessionId = new Map(tiles.map(tile => [tile.storedSessionId, tile]))
  const paneById = new Map(panes.map(pane => [pane.id, pane]))

  return shown.map(paneId => {
    const pane = paneById.get(paneId)
    const rawTitle = (pane?.data as undefined | WorkspaceTabChrome)?.tabTitle?.() ?? pane?.title ?? t.sidebar.sessions
    const storedId = paneId.startsWith(SESSION_TILE_PREFIX) ? paneId.slice(SESSION_TILE_PREFIX.length) : null
    const sessionId = storedId ?? (paneId === 'workspace' ? (focusedStoredSessionId ?? selectedStoredSessionId) : null)
    const tile = storedId ? tileBySessionId.get(storedId) : undefined
    const profile =
      tile?.ownerRoute?.targetProfile ??
      tile?.ownerRoute?.profile ??
      tile?.ownerProfile ??
      (paneId === 'workspace' ? (routeOwner?.profile ?? activeProfile) : activeProfile) ??
      null
    const connectionId =
      tile?.ownerRoute?.connectionId ?? (paneId === 'workspace' ? routeOwner?.connectionId : null) ?? null

    return {
      active: paneId === activePaneId,
      closable,
      connectionId,
      id: paneId,
      profile,
      sessionId,
      title: rawTitle
    }
  })
}

interface TitlebarPageIndicator {
  icon: string
  label: string
}

interface TitlebarPageLabels {
  agentSettings: string
  agents: string
  connections: string
  inbox: string
  page: string
  routines: string
  settings: string
}

function resolveTitlebarPage(
  pathname: string,
  search: string,
  labels: TitlebarPageLabels
): TitlebarPageIndicator | null {
  const path = pathname || '/'
  const view = appViewForPath(path)

  if (path === SETTINGS_ROUTE || path.startsWith(`${SETTINGS_ROUTE}/`)) {
    if (new URLSearchParams(search).has('agentProfile')) {
      return { icon: 'robot', label: labels.agentSettings }
    }

    return { icon: 'settings-gear', label: labels.settings }
  }

  if (
    path === PROFILES_ROUTE ||
    path.startsWith(`${PROFILES_ROUTE}/`) ||
    path === AGENTS_ROUTE ||
    path.startsWith(`${AGENTS_ROUTE}/`)
  ) {
    return { icon: 'robot', label: labels.agents }
  }

  if (path === CRON_ROUTE || path.startsWith(`${CRON_ROUTE}/`)) {
    return { icon: 'clock', label: labels.routines }
  }

  if (path === CONNECTIONS_ROUTE || path.startsWith(`${CONNECTIONS_ROUTE}/`)) {
    return { icon: 'symbol-misc', label: labels.connections }
  }

  if (path === INBOX_ROUTE || path.startsWith(`${INBOX_ROUTE}/`)) {
    return { icon: 'inbox', label: labels.inbox }
  }

  if (view === 'chat') {
    return null
  }

  const segment = path.split('/').filter(Boolean)[0] ?? view
  const label = segment
    .split('-')
    .filter(Boolean)
    .map(part => part[0]!.toUpperCase() + part.slice(1))
    .join(' ')

  return { icon: 'file', label: label || labels.page }
}

/** Full-width top window titlebar row for the portal shell.
 *  Leaves macOS traffic-light safe zone on the left, then renders sidebar toggle,
 *  back/forward history buttons, open chat tabs (with 16px agent orb + truncate),
 *  and the "+" new session tab action. */
export function PortalTitlebar() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const { left: leftEdge } = useSidebarEdges()
  const position = useStore($historyPosition)
  const workspacePage = useStore($workspaceIsPage)
  const openTab = useStore($newSessionTabAction)
  const tabs = useTitlebarTabs()
  const onChatView = appViewForPath(location.pathname) === 'chat' && !workspacePage
  const activePage = onChatView
    ? null
    : resolveTitlebarPage(location.pathname, location.search, {
        agentSettings: t.settings.pluginPages.agentSettings,
        agents: t.profiles.title,
        connections: connectionsCopy(getRuntimeI18nLocale()).page.title,
        inbox: t.sidebar.nav.inbox,
        page: t.artifactCard.open,
        routines: t.sidebar.nav.cron,
        settings: t.commandCenter.settings
      })
  const backDisabled = !canGoBack(position) && onChatView
  const forwardDisabled = !canGoForward(position)

  const handleTabSelect = useCallback(
    (paneId: string) => {
      triggerHaptic('tap')
      const tree = $layoutTree.get()
      const group = tree ? findGroupOfPane(tree, paneId) : null

      if (group) {
        activateTreePane(group.id, paneId)
      }

      if (!onChatView) {
        const storedId = $focusedStoredSessionId.get()
        void navigate(storedId ? sessionRoute(storedId) : NEW_CHAT_ROUTE)
      }
    },
    [navigate, onChatView]
  )

  return (
    <header aria-label={t.sidebar.sessions} className="portal-titlebar" data-slot="portal-titlebar" data-window-drag="">
      <div className="portal-titlebar-nav">
        <Tip
          label={
            <TipKeybindLabel
              actionId="view.toggleSidebar"
              text={leftEdge.open ? t.titlebar.hideSidebar : t.titlebar.showSidebar}
            />
          }
          placement="toolbar"
        >
          <button
            aria-expanded={leftEdge.open}
            aria-label={leftEdge.open ? t.titlebar.hideSidebar : t.titlebar.showSidebar}
            className="portal-titlebar-btn"
            data-titlebar-action="toggle-sidebar"
            onClick={() => {
              triggerHaptic('tap')
              leftEdge.toggle()
            }}
            type="button"
          >
            <Codicon aria-hidden name={leftEdge.open ? 'layout-sidebar-left' : 'layout-sidebar-left-off'} size="1rem" />
          </button>
        </Tip>

        <Tip label={t.common.back} placement="toolbar">
          <button
            aria-label={t.common.back}
            className="portal-titlebar-btn"
            data-titlebar-action="history-back"
            disabled={backDisabled}
            onClick={() => {
              triggerHaptic('tap')
              goBack(navigate)
            }}
            type="button"
          >
            <Codicon aria-hidden name="arrow-left" size="0.9375rem" />
          </button>
        </Tip>

        <Tip label={t.preview.web.goForward} placement="toolbar">
          <button
            aria-label={t.preview.web.goForward}
            className="portal-titlebar-btn"
            data-titlebar-action="history-forward"
            disabled={forwardDisabled}
            onClick={() => {
              triggerHaptic('tap')
              historyForward()
            }}
            type="button"
          >
            <Codicon aria-hidden name="arrow-right" size="0.9375rem" />
          </button>
        </Tip>
      </div>

      <div
        aria-label={t.sidebar.sessions}
        className="portal-titlebar-tabs"
        data-slot="portal-titlebar-tabs"
        role="tablist"
      >
        {tabs.map(tab => (
          <PortalTitlebarTabItem
            active={tab.active && onChatView}
            closable={tab.closable}
            closeLabel={`${t.common.close} ${typeof tab.title === 'string' ? tab.title : t.common.close.toLocaleLowerCase()}`}
            connectionId={tab.connectionId}
            id={tab.id}
            key={tab.id}
            onSelect={handleTabSelect}
            profile={tab.profile}
            sessionId={tab.sessionId}
            title={tab.title}
          />
        ))}

        {activePage && (
          <div
            aria-current="page"
            className="portal-titlebar-tab portal-titlebar-page-tab"
            data-active="true"
            data-slot="portal-titlebar-page-tab"
          >
            <Codicon aria-hidden className="portal-titlebar-page-icon" name={activePage.icon} size="0.875rem" />
            <span className="portal-titlebar-tab-title">{activePage.label}</span>
          </div>
        )}

        <Tip label={<TipKeybindLabel actionId="session.newTab" text={t.zones.newSessionTab} />} placement="toolbar">
          <button
            aria-label={t.zones.newSessionTab}
            className="portal-titlebar-btn portal-titlebar-new-tab"
            data-titlebar-action="new-tab"
            disabled={!openTab}
            onClick={() => {
              recordAction('session.newTab', 'click')
              openTab?.()
            }}
            type="button"
          >
            <Codicon aria-hidden name="add" size="0.9375rem" />
          </button>
        </Tip>
      </div>
    </header>
  )
}
