import { useStore } from '@nanostores/react'
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react'

import { NEW_CHAT_ROUTE } from '@/app/routes'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { KbdCombo } from '@/components/ui/kbd'
import { SearchField } from '@/components/ui/search-field'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { useStoreSelector } from '@/lib/use-session-slice'
import { recordIaAction } from '@/store/ia-metrics'
import { $bindings, bindingsFor } from '@/store/keybinds'
import { SESSION_SEARCH_FOCUS_EVENT } from '@/store/layout'
import { $portalSidebarStyle, isCondensedSidebarStyle } from '@/store/portal-sidebar-style'
import { $unreadFinishedSessionIds, markAllSessionsRead } from '@/store/session'
import { $unreadFinishedMarkers, ackAllSessionsRead } from '@/store/session-unread'

import { PortalFilterMenu, usePortalFilterCustomized } from './portal-filter-menu'

/** Secondary sidebar actions not already placed on the far-left icon rail (Library, Search, etc.). */
function PortalSidebarMoreMenu({
  hasUnread,
  onMarkAllRead,
  onOpenSearch
}: {
  hasUnread: boolean
  onMarkAllRead: () => void
  onOpenSearch: () => void
}) {
  const { t } = useI18n()
  const pathname = window.location.hash.replace(/^#/, '').split('?')[0] || NEW_CHAT_ROUTE
  const libraryActive = pathname === '/artifacts' || pathname.startsWith('/artifacts/')

  return (
    <DropdownMenu>
      <Tip label={t.composer.moreOptions}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={t.composer.moreOptions}
            className="portal-sidebar-head-btn"
            data-slot="sidebar-more-trigger"
            size="icon"
            type="button"
            variant="ghost"
          >
            <Codicon aria-hidden name="ellipsis" size="1rem" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent
        align="end"
        className="portal-nav-menu portal-sidebar-workspace-menu"
        side="bottom"
        sideOffset={6}
      >
        <DropdownMenuItem className="portal-nav-menu-item" onSelect={onOpenSearch}>
          <Codicon aria-hidden name="search" size="0.875rem" />
          <span>{t.sidebar.searchAria}</span>
        </DropdownMenuItem>
        {hasUnread && (
          <DropdownMenuItem className="portal-nav-menu-item" onSelect={onMarkAllRead}>
            <Codicon aria-hidden name="check-all" size="0.875rem" />
            <span>{t.sidebar.markAllRead}</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="portal-nav-menu-item"
          data-active={libraryActive ? 'true' : undefined}
          onSelect={() => {
            window.location.hash = '/artifacts'
          }}
        >
          <Codicon aria-hidden name="files" size="0.875rem" />
          <span>{t.sidebar.nav.artifacts}</span>
          {libraryActive && <Codicon aria-hidden className="portal-nav-menu-check" name="check" />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface PortalSidebarSearch {
  open: boolean
  id: string
  inputRef: RefObject<HTMLInputElement | null>
  toggleRef: RefObject<HTMLButtonElement | null>
  reveal: () => void
  close: () => void
}

/** Search lives behind the header's button (16292:15507): the button, the session-search shortcut
 *  and the command palette all bring the field out with focus in it; putting it away ends the search
 *  so the list returns whole. */
export function usePortalSidebarSearch(setQuery: (query: string) => void): PortalSidebarSearch {
  const inputRef = useRef<HTMLInputElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [open, setOpen] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)

  const reveal = useCallback(() => {
    setOpen(true)
    setFocusRequest(request => request + 1)
  }, [])

  useEffect(() => {
    if (focusRequest) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [focusRequest])

  useEffect(() => {
    window.addEventListener(SESSION_SEARCH_FOCUS_EVENT, reveal)

    return () => window.removeEventListener(SESSION_SEARCH_FOCUS_EVENT, reveal)
  }, [reveal])

  const close = () => {
    setOpen(false)
    setQuery('')
  }

  return { open, id, inputRef, toggleRef, reveal, close }
}

/** Slim and rows fold the filter into search: the header keeps only the search button, and the
 *  filter rides inside the field it brings out. A narrowed or reordered list keeps the filter in the
 *  header too, so the state that hides chats never hides itself. */
function useFilterInHeader(searchOpen: boolean): boolean {
  const condensed = isCondensedSidebarStyle(useStore($portalSidebarStyle))
  const customized = usePortalFilterCustomized()

  return !condensed || (customized && !searchOpen)
}

/** The chats column header matching the reference: "Agents" title on the left, and "+", sort/filter,
 *  and "…" icon buttons on the right. Search opens from the left icon rail or keyboard shortcut. */
export function PortalSidebarHead({ search, newSession }: { search: PortalSidebarSearch; newSession?: ReactNode }) {
  const { t } = useI18n()
  const filterInHeader = useFilterInHeader(search.open)
  const hasUnreadFinished = useStoreSelector($unreadFinishedSessionIds, ids => ids.length > 0)
  const hasPersistedMarkers = useStoreSelector($unreadFinishedMarkers, markers =>
    Object.values(markers).some(ids => ids.length > 0)
  )
  const hasUnread = hasUnreadFinished || hasPersistedMarkers
  const filterTriggerRef = useRef<HTMLButtonElement>(null)
  const markAllRead = () => {
    markAllSessionsRead()
    ackAllSessionsRead({ includeUnloadedProfiles: true })
  }

  return (
    <div className="portal-sidebar-head" data-window-drag="">
      <div className="portal-sidebar-brand">
        <span className="portal-sidebar-title">{t.profiles.title}</span>
      </div>
      <div
        className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
        data-slot="portal-sidebar-head-actions"
      >
        {newSession}
        {filterInHeader && (
          <PortalFilterMenu
            agentSwitch
            extraItems={
              hasUnread ? (
                <DropdownMenuItem onSelect={markAllRead}>
                  <Codicon aria-hidden className="text-muted-foreground" name="check-all" size="0.8125rem" />
                  {t.sidebar.markAllRead}
                </DropdownMenuItem>
              ) : undefined
            }
            triggerRef={filterTriggerRef}
          />
        )}
        <PortalSidebarMoreMenu
          hasUnread={hasUnread}
          onMarkAllRead={markAllRead}
          onOpenSearch={() => (search.open ? search.close() : search.reveal())}
        />
      </div>
    </div>
  )
}

interface PortalSidebarSearchFieldProps {
  search: PortalSidebarSearch
  query: string
  pending: boolean
  onChange: (query: string) => void
}

/** The field the header's button brings out: New chat's row — its slot on the rim instead of the
 *  fill — the shortcut's keycaps at its end while it rests. Held in New chat's own place, so the
 *  sections under it never move when it comes out or goes away. Escape on an empty field puts it
 *  away, back on its button. */
export function PortalSidebarSearchField({ search, query, pending, onChange }: PortalSidebarSearchFieldProps) {
  const { t } = useI18n()
  const bindings = useStore($bindings)
  // The keycaps name the shortcut while the field rests; typing hands the end of the row to Clear.
  const shortcut = query ? undefined : bindingsFor('session.focusSearch', bindings)[0]
  const filterInField = isCondensedSidebarStyle(useStore($portalSidebarStyle))

  return (
    <div className="portal-sidebar-search-row" id={search.id}>
      <SearchField
        aria-label={t.sidebar.searchAria}
        containerClassName="portal-sidebar-search"
        escapeClears
        inputRef={search.inputRef}
        loading={pending}
        onChange={onChange}
        onClear={() => {
          onChange('')
          search.close()
          search.toggleRef.current?.focus()
        }}
        onFocus={() => recordIaAction('ia.search.opened')}
        onKeyDown={event => {
          if (event.key !== 'Escape') {
            return
          }

          event.preventDefault()
          event.stopPropagation()

          // One press, one thing: Escape clears the query first, the next puts the field away.
          if (query) {
            onChange('')
          } else {
            search.close()
            search.toggleRef.current?.focus()
          }
        }}
        placeholder="Search"
        trailingAction={
          <>
            {shortcut && (
              <KbdCombo aria-hidden className="portal-kbd" combo={shortcut} data-slot="session-search-shortcut" />
            )}
            {filterInField && <PortalFilterMenu agentSwitch />}
          </>
        }
        value={query}
      />
    </div>
  )
}
