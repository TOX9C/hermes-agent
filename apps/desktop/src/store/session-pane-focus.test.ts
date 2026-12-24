// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { paneMirror } from '@/app/chat/pane-mirror'
import { openSession } from '@/app/open-session'
import { sessionRoute } from '@/app/routes'
import { closeAllTreeTabs } from '@/components/pane-shell/tree/close-tabs'
import * as model from '@/components/pane-shell/tree/model'
import * as tree from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import { applyDesktopOverlay } from '@/store/profile-share'
import * as session from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import * as states from '@/store/session-states'
import { rememberSessionTileStack } from '@/store/session-states/chat-splits'
import { $shellChoice } from '@/store/shell-variant'

// These app-lifetime watchers have no unsubscribe API. Install them once in
// Vitest's isolated file graph, not once per case (which accumulates listeners).
beforeAll(() => {
  const disposeWorkspace = registry.register({
    area: 'panes',
    data: { placement: 'main', uncloseable: true },
    id: 'workspace',
    render: () => null,
    title: 'Chat'
  })

  tree.watchContributedPanes()
  paneMirror({
    source: states.$sessionTiles,
    key: tile => tile.storedSessionId,
    prefix: 'session-tile',
    dir: tile => tile.dir,
    anchor: tile => tile.anchor,
    before: tile => tile.before,
    minWidth: '20rem',
    title: id => id,
    render: () => null,
    close: states.closeSessionTile
  })()

  return disposeWorkspace
})

function resetState() {
  // Empty the source while the mirror is live so it also disposes its pane.
  states.$sessionTiles.get().forEach(tile => states.discardSessionTile(tile.storedSessionId))
  $shellChoice.set(null)
  tree.$layoutTree.set(null)
  tree.$activeTreeGroup.set(null)
  tree.$activePresetId.set('default')
  session.$selectedStoredSessionId.set(null)
  session.$lastReadAtBySessionId.set({})
  window.localStorage.clear()
}

describe('Portal sidebar session targeting', () => {
  const navigate = vi.fn()
  const pane = (id: string) => `session-tile:${id}`
  const groupOf = (id: string) => model.findGroupOfPane(tree.$layoutTree.get()!, pane(id))!

  beforeEach(() => {
    resetState()
    navigate.mockClear()
    $shellChoice.set(true)
    tree.declareDefaultTree(
      model.split('row', [model.group(['sessions'], { id: 'sidebar' }), model.group(['workspace'], { id: 'main' })])
    )
    session.$selectedStoredSessionId.set('primary')
    states.openSessionTile('middle', 'right', 'workspace')
    states.openSessionTile('right', 'right', pane('middle'))
  })

  afterEach(resetState)

  it('opens each chat as a tab in the split last worked in, replacing nothing', () => {
    const middle = groupOf('middle').id
    const right = groupOf('right').id
    const ownerRoute = { connectionId: 'other-host', profile: 'writer' }
    tree.noteActiveTreeGroup(middle)
    tree.noteActiveTreeGroup('sidebar')
    openSession('first', navigate, 'sidebar', { ownerRoute, workspaceMode: 'sessions' })

    expect(groupOf('first')).toMatchObject({ active: pane('first'), id: middle })
    expect(groupOf('first').panes.toSorted()).toEqual([pane('first'), pane('middle')])
    expect(states.sessionTileOwnerRoute('first')).toEqual(ownerRoute)
    expect(groupOf('right').active).toBe(pane('right'))
    expect($focusedStoredSessionId.get()).toBe('first')

    tree.noteActiveTreeGroup(right)
    tree.noteActiveTreeGroup('sidebar')
    openSession('second', navigate, 'in-place')
    expect(groupOf('second')).toMatchObject({ active: pane('second'), id: right })
    expect(groupOf('right').id).toBe(right)
    expect(session.$selectedStoredSessionId.get()).toBe('primary')
    expect(navigate).not.toHaveBeenCalledWith(sessionRoute('second'))
  })

  it('jumps to an existing chat, main included, and opens the next one beside it', () => {
    tree.noteActiveTreeGroup(groupOf('right').id)
    tree.noteActiveTreeGroup('sidebar')
    openSession('middle', navigate, 'sidebar')
    expect($focusedStoredSessionId.get()).toBe('middle')
    expect(groupOf('right').panes).toEqual([pane('right')])

    tree.noteActiveTreeGroup('sidebar')
    openSession('primary', navigate, 'sidebar')
    expect($focusedStoredSessionId.get()).toBe('primary')
    tree.noteActiveTreeGroup('sidebar')
    openSession('fresh', navigate, 'sidebar')
    expect(groupOf('fresh')).toMatchObject({ active: pane('fresh'), id: 'main' })
    expect(session.$selectedStoredSessionId.get()).toBe('primary')
  })

  it('fills a blank main chat only for a pick made from its own split', () => {
    session.$selectedStoredSessionId.set(null)
    window.history.replaceState(null, '', '/#/')
    tree.noteActiveTreeGroup(groupOf('right').id)
    tree.noteActiveTreeGroup('sidebar')
    openSession('beside', navigate, 'sidebar')
    expect(groupOf('beside').id).toBe(groupOf('right').id)

    tree.noteActiveTreeGroup('main')
    tree.noteActiveTreeGroup('sidebar')
    openSession('fresh', navigate, 'sidebar')
    expect(navigate).toHaveBeenLastCalledWith(sessionRoute('fresh'), { replace: true })
  })

  it.each(['workspace', pane('stacked')])('closes every tab from the menu of any of them, main last: %s', from => {
    const closed: string[] = []
    tree.registerPaneCloser('workspace', () => closed.push(String(states.$sessionTiles.get().length)))
    onTestFinished(() => tree.registerPaneCloser('workspace'))
    states.openSessionTile('stacked', 'center', 'workspace')

    closeAllTreeTabs(from, states.closeAllOpenSessionTiles)
    expect(states.$sessionTiles.get().map(tile => tile.storedSessionId)).toEqual(['middle', 'right'])
    expect(closed).toEqual(['2'])
  })

  it('keeps classic on the main route', () => {
    tree.noteActiveTreeGroup(groupOf('right').id)
    $shellChoice.set(false)
    openSession('classic', navigate, 'sidebar')
    expect(navigate).toHaveBeenCalledWith(sessionRoute('classic'))
    expect(groupOf('right').panes).toEqual([pane('right')])
  })

  it('breaks dock-anchor cycles when closing a split into a non-workspace group', () => {
    // `right` is anchored to `middle`, and `middle` is anchored to `workspace`.
    // Merging `middle` into `right`'s non-workspace group leaves `right` as the active anchor:
    // it must inherit `middle`'s external anchor ('workspace') instead of pointing back at `middle`.
    tree.moveTreePane(pane('middle'), { groupId: groupOf('right').id, pos: 'center' })
    rememberSessionTileStack(pane('right'))

    const saved = states.$sessionTiles.get()
    const middleTile = saved.find(tile => tile.storedSessionId === 'middle')
    const rightTile = saved.find(tile => tile.storedSessionId === 'right')
    expect(middleTile?.anchor).toBe(pane('right'))
    expect(middleTile?.dir).toBe('center')
    expect(rightTile?.anchor).toBe('workspace')
    expect(rightTile?.before).toBeUndefined()
  })
})

function setup() {
  tree.declareDefaultTree(model.group(['workspace'], { active: 'workspace', id: 'main' }))
  session.$selectedStoredSessionId.set('previous-chat')

  const scope = {
    ownerRoute: { connectionId: 'remote-a', mode: 'remote' as const, profile: 'writer' },
    workspaceMode: 'bots' as const,
    workspaceOwnerKey: 'remote-a::writer',
    workspaceTabTitle: 'Bot Chat'
  }

  states.openSessionTile('canonical-chat', 'center', 'workspace', undefined, scope)

  return { model, scope, session, states, tree }
}

describe('focusing a saved Bot Chat requires a visible pane', () => {
  let ctx: ReturnType<typeof setup>
  const paneId = 'session-tile:canonical-chat'

  beforeEach(() => {
    resetState()
    ctx = setup()
    expect(model.findGroupOfPane(tree.$layoutTree.get()!, 'workspace')?.id).toBe('main')
    expect(states.$sessionTiles.get().map(tile => tile.storedSessionId)).toEqual(['canonical-chat'])
  })

  afterEach(resetState)

  it('re-adopts a saved tab after a profile overlay replaces the layout', () => {
    const { model, scope, states, tree } = ctx
    const saved = states.$sessionTiles.get()
    applyDesktopOverlay('imported-profile', {
      version: 1,
      layoutTree: model.group(['workspace'], { active: 'workspace', id: 'imported-main' })
    })
    expect(model.findGroupOfPane(tree.$layoutTree.get()!, paneId)).toBeNull()

    expect(states.focusWorkspaceOwnerSessionTile(scope.workspaceOwnerKey, undefined, ['canonical-chat'])).toBe(
      'canonical-chat'
    )
    expect(tree.isPaneVisible(paneId)).toBe(true)
    expect(tree.$activeTreeGroup.get()).toBe('imported-main')
    expect(states.$sessionTiles.get()).toEqual(saved)
    expect(states.sessionTileOwnerRoute('canonical-chat')).toEqual(scope.ownerRoute)
  })

  it('reports a miss through both helpers if the layout cannot place the saved tab', () => {
    const { scope, session, states, tree } = ctx
    tree.$layoutTree.set(null)

    expect(states.focusOpenSession('canonical-chat', scope)).toBeNull()
    expect(states.focusWorkspaceOwnerSessionTile(scope.workspaceOwnerKey, undefined, ['canonical-chat'])).toBeNull()
    expect(session.$selectedStoredSessionId.get()).toBe('previous-chat')
    expect(states.$sessionTiles.get().map(tile => tile.storedSessionId)).toEqual(['canonical-chat'])
  })
})
