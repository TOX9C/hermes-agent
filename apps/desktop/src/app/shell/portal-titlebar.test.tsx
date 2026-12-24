// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HashRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { paneMirror } from '@/app/chat/pane-mirror'
import { group } from '@/components/pane-shell/tree/model'
import * as tree from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import { $selectedStoredSessionId } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $sessionTiles, closeSessionTile, openSessionTile, saveTiles } from '@/store/session-states'
import { $shellChoice } from '@/store/shell-variant'

import { PortalTitlebar } from './portal-titlebar'

beforeAll(() => {
  const dispose = registry.register({
    area: 'panes',
    data: { placement: 'main', uncloseable: true },
    id: 'workspace',
    render: () => null,
    title: 'Main'
  })

  tree.watchContributedPanes()
  paneMirror({
    source: $sessionTiles,
    key: tile => tile.storedSessionId,
    prefix: 'session-tile',
    dir: () => 'center',
    minWidth: '20rem',
    title: id => id,
    render: () => null,
    close: closeSessionTile
  })()

  return dispose
})

beforeEach(() => {
  $shellChoice.set(true)
  window.location.hash = '#/main-chat'
  tree.declareDefaultTree(group(['workspace'], { active: 'workspace', id: 'main' }))
  $selectedStoredSessionId.set('main-chat')
  openSessionTile('first', 'center', 'workspace')
  openSessionTile('second', 'center', 'workspace')
  render(
    <HashRouter>
      <PortalTitlebar />
    </HashRouter>
  )
})

afterEach(() => {
  cleanup()
  saveTiles([])
  $selectedStoredSessionId.set(null)
  tree.$layoutTree.set(null)
  tree.$activeTreeGroup.set(null)
  $shellChoice.set(null)
  window.location.hash = '#/'
})

const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(name) })
const open = () => $sessionTiles.get().map(tile => tile.storedSessionId)

describe('Portal title bar tabs', () => {
  it.each([
    [
      'middle-click',
      (el: HTMLElement) => {
        fireEvent.pointerDown(el, { button: 1 })
        fireEvent.pointerUp(el, { button: 1 })
      }
    ],
    ['⌘-click', (el: HTMLElement) => fireEvent.click(el, { metaKey: true })],
    ['Delete', (el: HTMLElement) => fireEvent.keyDown(el, { key: 'Delete' })]
  ])('%s closes that tab and no other', (_name, close) => {
    close(tab('first'))
    expect(open()).toEqual(['second'])
  })

  it('shows the picked chat over a page without giving up the main chat', () => {
    window.location.hash = '#/settings'
    fireEvent.click(tab('second'))
    expect($focusedStoredSessionId.get()).toBe('second')
    expect(window.location.hash).toBe('#/main-chat')
    expect(open()).toEqual(['first', 'second'])
  })
})
