import { compactNumber } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useLocation, useNavigate } from 'react-router'

import {
  appViewForPath,
  CONNECTIONS_ROUTE,
  CRON_ROUTE,
  INBOX_ROUTE,
  NEW_CHAT_ROUTE,
  PROFILES_ROUTE,
  SETTINGS_ROUTE
} from '@/app/routes'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { getRuntimeI18nLocale } from '@/i18n/runtime'
import { $inboxAvailable, $inboxUnreadCount } from '@/store/inbox'
import { requestSessionSearchFocus } from '@/store/layout'

import { connectionsCopy } from '../capabilities/connectors/redesign/connections-copy'

export interface PortalRailDestination {
  icon: string
  id: 'chats' | 'agents' | 'routines' | 'connections' | 'inbox' | 'settings'
  label: string
  route: string
}

/** Shared destination routes matching `PortalWorkspaceMenu` in `portal-sidebar-head.tsx`. */
export const PORTAL_RAIL_DESTINATIONS: readonly PortalRailDestination[] = [
  { icon: 'home', id: 'chats', label: 'Chats', route: NEW_CHAT_ROUTE },
  { icon: 'robot', id: 'agents', label: 'Agents', route: PROFILES_ROUTE },
  { icon: 'clock', id: 'routines', label: 'Routines', route: CRON_ROUTE },
  { icon: 'symbol-misc', id: 'connections', label: 'Connections', route: CONNECTIONS_ROUTE }
] as const

export const PORTAL_RAIL_BOTTOM_DESTINATIONS = {
  inbox: { icon: 'inbox', id: 'inbox', label: 'Inbox', route: INBOX_ROUTE } as const,
  settings: { icon: 'settings-gear', id: 'settings', label: 'Settings', route: SETTINGS_ROUTE } as const
} as const

function isAgentSettingsRoute(pathname: string, search: string): boolean {
  return (
    (pathname === SETTINGS_ROUTE || pathname.startsWith(`${SETTINGS_ROUTE}/`)) &&
    new URLSearchParams(search).has('agentProfile')
  )
}

function isDestinationActive(destination: PortalRailDestination, pathname: string, search: string): boolean {
  const agentSettings = isAgentSettingsRoute(pathname, search)

  if (destination.id === 'agents') {
    return agentSettings || pathname === destination.route || pathname.startsWith(`${destination.route}/`)
  }

  if (destination.id === 'settings') {
    return !agentSettings && (pathname === destination.route || pathname.startsWith(`${destination.route}/`))
  }

  if (destination.id === 'chats') {
    return pathname === NEW_CHAT_ROUTE || appViewForPath(pathname) === 'chat'
  }

  return pathname === destination.route || pathname.startsWith(`${destination.route}/`)
}

/** Far-left monochrome icon rail for the portal shell. Sits full-height beneath the titlebar. */
export function PortalRail() {
  const { t } = useI18n()
  const location = useLocation()
  const navigate = useNavigate()
  const inboxAvailable = useStore($inboxAvailable)
  const inboxUnreadCount = useStore($inboxUnreadCount)
  const pathname = location.pathname || '/'
  const search = location.search || ''
  const onChatView = isDestinationActive(PORTAL_RAIL_DESTINATIONS[0], pathname, search)

  const go = (route: string) => {
    void navigate(route)
  }

  const handleSearch = () => {
    if (!onChatView) {
      void navigate(NEW_CHAT_ROUTE)
      window.setTimeout(() => {
        requestSessionSearchFocus()
      }, 0)

      return
    }

    requestSessionSearchFocus()
  }

  const labelFor = (dest: PortalRailDestination): string => {
    switch (dest.id) {
      case 'chats':
        return t.simplifiedAgents.chats || dest.label
      case 'agents':
        return t.profiles.title
      case 'routines':
        return t.sidebar.nav.cron
      case 'connections':
        return connectionsCopy(getRuntimeI18nLocale()).page.title
      case 'inbox':
        return t.sidebar.nav.inbox || dest.label
      case 'settings':
        return t.titlebar.openSettings || dest.label
    }
  }

  return (
    <nav aria-label={t.sidebar.profileRail} className="portal-icon-rail" data-slot="portal-icon-rail">
      <div className="portal-icon-rail-group">
        <Tip label={t.sidebar.searchAria} placement="toolbar" side="right">
          <button
            aria-label={t.sidebar.searchAria}
            className="portal-icon-rail-button"
            data-rail-item="search"
            onClick={handleSearch}
            type="button"
          >
            <Codicon aria-hidden name="search" size="1.125rem" />
          </button>
        </Tip>

        {PORTAL_RAIL_DESTINATIONS.map(dest => {
          const active = isDestinationActive(dest, pathname, search)
          const label = labelFor(dest)

          return (
            <Tip key={dest.id} label={label} placement="toolbar" side="right">
              <button
                aria-current={active ? 'page' : undefined}
                aria-label={label}
                className="portal-icon-rail-button"
                data-active={active ? 'true' : undefined}
                data-rail-item={dest.id}
                onClick={() => go(dest.route)}
                type="button"
              >
                <Codicon aria-hidden name={dest.icon} size="1.125rem" />
              </button>
            </Tip>
          )
        })}
      </div>

      <div className="portal-icon-rail-group">
        {inboxAvailable && (
          <Tip label={labelFor(PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox)} placement="toolbar" side="right">
            <button
              aria-current={
                isDestinationActive(PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox, pathname, search) ? 'page' : undefined
              }
              aria-label={labelFor(PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox)}
              className="portal-icon-rail-button"
              data-active={
                isDestinationActive(PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox, pathname, search) ? 'true' : undefined
              }
              data-rail-item="inbox"
              onClick={() => go(PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox.route)}
              type="button"
            >
              <Codicon aria-hidden name={PORTAL_RAIL_BOTTOM_DESTINATIONS.inbox.icon} size="1.125rem" />
              {inboxUnreadCount > 0 && (
                <span aria-hidden className="portal-icon-rail-badge" data-slot="portal-rail-inbox-badge">
                  {compactNumber(inboxUnreadCount)}
                </span>
              )}
            </button>
          </Tip>
        )}

        <Tip label={labelFor(PORTAL_RAIL_BOTTOM_DESTINATIONS.settings)} placement="toolbar" side="right">
          <button
            aria-current={
              isDestinationActive(PORTAL_RAIL_BOTTOM_DESTINATIONS.settings, pathname, search) ? 'page' : undefined
            }
            aria-label={labelFor(PORTAL_RAIL_BOTTOM_DESTINATIONS.settings)}
            className="portal-icon-rail-button"
            data-active={
              isDestinationActive(PORTAL_RAIL_BOTTOM_DESTINATIONS.settings, pathname, search) ? 'true' : undefined
            }
            data-rail-item="settings"
            onClick={() => go(PORTAL_RAIL_BOTTOM_DESTINATIONS.settings.route)}
            type="button"
          >
            <Codicon aria-hidden name={PORTAL_RAIL_BOTTOM_DESTINATIONS.settings.icon} size="1.125rem" />
          </button>
        </Tip>
      </div>
    </nav>
  )
}
