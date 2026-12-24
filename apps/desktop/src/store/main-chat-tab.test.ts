// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { stashSessionDraft } from './composer'
import { keepLeavingChatTab, mainChatIsBlank, markMainChatClosing } from './main-chat-tab'
import { $activeSessionId, $selectedStoredSessionId } from './session'
import { $botChatScopes, $sessionStates, $sessionTiles, saveTiles, setSessionTileWorkspaceScope } from './session-states'
import { $shellChoice } from './shell-variant'

const openTabs = () => $sessionTiles.get().map(tile => tile.storedSessionId)

/** Main moves from one chat to another, the way a resume does it. */
function switchMain(from: string, to: string, runtime: null | string = null) {
  $selectedStoredSessionId.set(to)
  keepLeavingChatTab(from, runtime, to)
}

const publish = (runtimeId: string, messages: unknown[]) =>
  $sessionStates.set({ ...$sessionStates.get(), [runtimeId]: { busy: false, messages } as never })

beforeEach(() => {
  $shellChoice.set(true)
  saveTiles([])
})

afterEach(() => {
  markMainChatClosing(null)
  stashSessionDraft('draft', '', [])
  $botChatScopes.set({})
  saveTiles([])
  $sessionStates.set({})
  $activeSessionId.set(null)
  $selectedStoredSessionId.set(null)
  $shellChoice.set(null)
})

describe('a chat that leaves main', () => {
  it('keeps a tab, whether or not the user wrote in it', () => {
    switchMain('a', 'b')
    switchMain('b', 'c')
    expect(openTabs()).toEqual(['a', 'b'])
    expect($sessionTiles.get()[0]).toMatchObject({ anchor: 'workspace', dir: 'center' })
  })

  it('leaves no tab when the user closed it, and only that once', () => {
    markMainChatClosing('a')
    switchMain('a', 'b')
    expect(openTabs()).toEqual([])

    switchMain('a', 'b')
    expect(openTabs()).toEqual(['a'])
  })

  it('leaves no tab when it was a new chat nobody used', () => {
    publish('rt', [])
    switchMain('draft', 'b', 'rt')
    expect(openTabs()).toEqual([])
  })

  it('keeps an agent chat under its agent', () => {
    const ownerRoute = { connectionId: 'local', profile: 'helper' }
    setSessionTileWorkspaceScope('bot', { ownerRoute, workspaceMode: 'bots', workspaceOwnerKey: 'k', workspaceTabTitle: 'Helper' })
    switchMain('bot', 'b')
    expect($sessionTiles.get()[0]).toMatchObject({ ownerRoute, storedSessionId: 'bot', workspaceMode: 'bots', workspaceTabTitle: 'Helper' })
  })

  it('stays where it is when it has a split of its own', () => {
    $sessionTiles.set([{ dir: 'right', storedSessionId: 'a', workspaceMode: 'sessions' }])
    keepLeavingChatTab('a', null, null)
    expect($sessionTiles.get()).toHaveLength(1)
    expect($sessionTiles.get()[0]?.dir).toBe('right')
  })

  it('leaves classic as it was', () => {
    $shellChoice.set(false)
    switchMain('a', 'b')
    expect(openTabs()).toEqual([])
  })
})

describe('mainChatIsBlank', () => {
  const select = (stored: string, runtime: string) => {
    $selectedStoredSessionId.set(stored)
    $activeSessionId.set(runtime)
  }

  it('is true for no chat and for a created one nobody used', () => {
    expect(mainChatIsBlank()).toBe(true)
    select('draft', 'rt')
    publish('rt', [])
    expect(mainChatIsBlank()).toBe(true)
  })

  it('is false once there are messages, typed words, or a chat still loading', () => {
    select('draft', 'rt')
    expect(mainChatIsBlank()).toBe(false)
    publish('rt', [{ id: 'm' }])
    expect(mainChatIsBlank()).toBe(false)
    publish('rt', [])
    stashSessionDraft('draft', 'half a thought', [])
    expect(mainChatIsBlank()).toBe(false)
  })
})
