import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { $cronSessions, $selectedStoredSessionId, $sessions } from '@/store/session'
import type * as SessionStates from '@/store/session-states'
import { $sessionTiles } from '@/store/session-states'
import { $shellChoice } from '@/store/shell-variant'
import { makeSessionInfo } from '@/test/session-info'

import { ARTIFACTS_ROUTE } from '../routes'

import {
  currentSessionVisit,
  leavePageForChat,
  noteSessionVisit,
  replaySessionVisit,
  SESSION_VISIT_STATE_KEY,
  sessionVisitFromState
} from './session-history'

const focusOpenSession = vi.hoisted(() => vi.fn())
const frontWorkspacePane = vi.hoisted(() => vi.fn())
const openSessionTile = vi.hoisted(() => vi.fn())
const markSelectionRestore = vi.hoisted(() => vi.fn((_forSessionId?: string) => undefined))
const sessionOwnerOpenable = vi.hoisted(() => vi.fn((_id: string, _owner?: unknown) => true))

vi.mock('@/store/session-states', async importOriginal => ({
  ...(await importOriginal<typeof SessionStates>()),
  focusOpenSession: (id: string, scope?: unknown) => focusOpenSession(id, scope),
  frontWorkspacePane,
  markSelectionRestore,
  openSessionTile,
  sessionOwnerOpenable: (id: string, owner?: unknown) => sessionOwnerOpenable(id, owner)
}))

beforeEach(() => {
  focusOpenSession.mockReset()
  frontWorkspacePane.mockReset()
  markSelectionRestore.mockReset()
  openSessionTile.mockReset()
  sessionOwnerOpenable.mockReset()
  sessionOwnerOpenable.mockReturnValue(true)
  $selectedStoredSessionId.set(null)
  $sessions.set([])
  $cronSessions.set([])
  $sessionTiles.set([])
  window.history.replaceState(null, '', '/#/A')
})

describe('noteSessionVisit', () => {
  it('records a tab visit as a state-only entry on the live route', () => {
    const navigate = vi.fn()
    window.history.replaceState({ usr: { kept: 'yes' } }, '', '/#/B?profile=work')

    expect(
      noteSessionVisit(
        navigate,
        's1',
        { workspaceMode: 'sessions', ownerRoute: { connectionId: 'local', profile: 'work' } },
        { before: null, focused: 'tile' }
      )
    ).toBe(true)

    expect(navigate).toHaveBeenCalledWith('/B?profile=work', {
      state: {
        kept: 'yes',
        [SESSION_VISIT_STATE_KEY]: {
          sessionId: 's1',
          scope: { ownerRoute: { connectionId: 'local', profile: 'work' }, workspaceMode: 'sessions' }
        }
      }
    })
  })

  it('records a main focus as a plain entry so Back can return to the tab it left', () => {
    const navigate = vi.fn()
    window.history.replaceState(
      {
        usr: {
          [SESSION_VISIT_STATE_KEY]: { sessionId: 'tab-b', scope: { workspaceMode: 'sessions' } },
          kept: 'yes'
        }
      },
      '',
      '/#/A'
    )

    expect(
      noteSessionVisit(navigate, 'A', { workspaceMode: 'sessions' }, { before: 'tab-b', focused: 'main' })
    ).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/A', { state: { kept: 'yes' } })
  })

  it('ignores a main focus on a page (the page entry is what Back returns to)', () => {
    const navigate = vi.fn()
    window.history.replaceState(null, '', `/#${ARTIFACTS_ROUTE}`)

    expect(
      noteSessionVisit(navigate, 'A', { workspaceMode: 'sessions' }, { before: 'tab-b', focused: 'main' })
    ).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('ignores a focus that is not a session tab or main session', () => {
    const navigate = vi.fn()

    expect(noteSessionVisit(navigate, 's1', { workspaceMode: 'sessions' }, { before: null, focused: null })).toBe(
      false
    )
    expect(navigate).not.toHaveBeenCalled()
  })

  it('ignores a re-select of the chat that already has focus', () => {
    const navigate = vi.fn()

    expect(noteSessionVisit(navigate, 's1', { workspaceMode: 'sessions' }, { before: 's1', focused: 'tile' })).toBe(
      false
    )
    expect(noteSessionVisit(navigate, 's1', { workspaceMode: 'sessions' }, { before: 's1', focused: 'main' })).toBe(
      false
    )
    expect(navigate).not.toHaveBeenCalled()
  })

  it('ignores a chat the current entry already names', () => {
    const navigate = vi.fn()
    window.history.replaceState(
      { usr: { [SESSION_VISIT_STATE_KEY]: { sessionId: 's1', scope: { workspaceMode: 'sessions' } } } },
      '',
      '/#/A'
    )

    expect(currentSessionVisit()?.sessionId).toBe('s1')
    expect(noteSessionVisit(navigate, 's1', { workspaceMode: 'sessions' }, { before: 's0', focused: 'tile' })).toBe(
      false
    )
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('sessionVisitFromState', () => {
  it('rejects anything that is not a visit', () => {
    expect(sessionVisitFromState(null)).toBeNull()
    expect(sessionVisitFromState({})).toBeNull()
    expect(sessionVisitFromState({ [SESSION_VISIT_STATE_KEY]: { sessionId: '' } })).toBeNull()
    expect(sessionVisitFromState({ [SESSION_VISIT_STATE_KEY]: { sessionId: 's', scope: {} } })).toBeNull()
  })
})

describe('replaySessionVisit', () => {
  const visit = { sessionId: 's1', scope: { workspaceMode: 'sessions' as const } }

  it('fronts the tab the visit recorded and scopes selection restore to a changing main route', () => {
    const navigate = vi.fn()
    $selectedStoredSessionId.set('C')
    focusOpenSession.mockReturnValue('tile')

    expect(replaySessionVisit(navigate, visit, '/A')).toBe(true)
    expect(focusOpenSession).toHaveBeenCalledWith('s1', { workspaceMode: 'sessions' })
    expect(markSelectionRestore).toHaveBeenCalledWith('A')
    expect(navigate).not.toHaveBeenCalled()
  })

  it('leaves selection restore unarmed when the underlying main route is already selected', () => {
    const navigate = vi.fn()
    $selectedStoredSessionId.set('A')
    focusOpenSession.mockReturnValue('tile')

    expect(replaySessionVisit(navigate, visit, '/A')).toBe(true)
    expect(focusOpenSession).toHaveBeenCalledWith('s1', { workspaceMode: 'sessions' })
    expect(markSelectionRestore).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it.each([
    ['a recent chat', $sessions, visit.scope],
    ['a cron chat outside the recent slice', $cronSessions, visit.scope],
    [
      'a chat of another owner',
      $sessions,
      { ownerRoute: { connectionId: 'cloud', profile: 'work' }, workspaceMode: 'sessions' as const }
    ]
  ])('reopens a closed tab as a tab, leaving main alone: %s', (_name, rows, scope) => {
    const navigate = vi.fn()
    focusOpenSession.mockReturnValue(null)
    rows.set([makeSessionInfo({ id: 's1' })])

    expect(replaySessionVisit(navigate, { sessionId: 's1', scope })).toBe(true)
    expect(openSessionTile).toHaveBeenCalledWith('s1', 'center', undefined, undefined, scope)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('reopens a closed tab in main in classic, carrying its owner into the URL', () => {
    const navigate = vi.fn()
    $shellChoice.set(false)
    onTestFinished(() => $shellChoice.set(null))
    focusOpenSession.mockReturnValue(null)
    $sessions.set([makeSessionInfo({ id: 's1' })])

    replaySessionVisit(navigate, {
      sessionId: 's1',
      scope: { ownerRoute: { connectionId: 'cloud', profile: 'work' }, workspaceMode: 'sessions' }
    })

    expect(navigate).toHaveBeenCalledWith('/s1?connection=cloud&profile=work', { replace: true })
    expect(openSessionTile).not.toHaveBeenCalled()
  })

  it('refuses a chat the current profile cannot open', () => {
    const navigate = vi.fn()
    focusOpenSession.mockReturnValue(null)
    $sessions.set([makeSessionInfo({ id: 's1' })])
    sessionOwnerOpenable.mockReturnValue(false)

    expect(replaySessionVisit(navigate, visit)).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('leaves the view alone when the chat is gone', () => {
    const navigate = vi.fn()
    focusOpenSession.mockReturnValue(null)

    expect(replaySessionVisit(navigate, visit)).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('leaves the view alone while a workspace page covers the chat', () => {
    const navigate = vi.fn()

    expect(replaySessionVisit(navigate, visit, ARTIFACTS_ROUTE)).toBe(false)
    expect(focusOpenSession).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('leavePageForChat', () => {
  it('returns to the chat main holds, not to the picked tab, so neither tab is lost', () => {
    const navigate = vi.fn()
    $selectedStoredSessionId.set('main-chat')
    window.history.replaceState(null, '', '/#/settings')

    expect(leavePageForChat(navigate, 'tab-chat', { workspaceMode: 'sessions' }, 'tile')).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/main-chat', {
      state: { [SESSION_VISIT_STATE_KEY]: { sessionId: 'tab-chat', scope: { workspaceMode: 'sessions' } } }
    })
  })

  it('does nothing while the chats are on screen', () => {
    const navigate = vi.fn()

    expect(leavePageForChat(navigate, 'tab-chat', { workspaceMode: 'sessions' }, 'tile')).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })
})
