// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetMessagedChat, keepMessagedChatTab, noteChatMessaged } from './messaged-chats'
import { $selectedStoredSessionId } from './session'
import { $sessionTiles, setSessionTileWorkspaceScope } from './session-states'
import { $shellChoice } from './shell-variant'

const openTabs = () => $sessionTiles.get().map(tile => tile.storedSessionId)

/** Main moves from one chat to another, the way a resume does it. */
function switchMain(from: string, to: string, runtime: null | string = null) {
  $selectedStoredSessionId.set(to)
  keepMessagedChatTab(from, runtime, to)
}

describe('a chat the user wrote in', () => {
  beforeEach(() => {
    $shellChoice.set(true)
    $sessionTiles.set([])
  })

  afterEach(() => {
    forgetMessagedChat('a', 'b', 'bot', 'rt-a')
    $sessionTiles.set([])
    $selectedStoredSessionId.set(null)
    $shellChoice.set(null)
  })

  it('keeps its tab when another chat opens; one only looked at does not', () => {
    noteChatMessaged('a')
    switchMain('a', 'b')
    expect(openTabs()).toEqual(['a'])
    expect($sessionTiles.get()[0]).toMatchObject({ anchor: 'workspace', dir: 'center' })

    switchMain('b', 'c')
    expect(openTabs()).toEqual(['a'])
  })

  it('is recognised by the runtime of a brand-new chat', () => {
    noteChatMessaged(null, 'rt-a')
    switchMain('a', 'b', 'rt-a')
    expect(openTabs()).toEqual(['a'])
  })

  it('still keeps its tab after the app restarts', async () => {
    noteChatMessaged('a')
    vi.resetModules()

    const restarted = {
      ...(await import('./messaged-chats')),
      ...(await import('./session')),
      ...(await import('./session-states')),
      ...(await import('./shell-variant'))
    }

    restarted.$shellChoice.set(true)
    restarted.$sessionTiles.set([])
    restarted.$selectedStoredSessionId.set('b')
    restarted.keepMessagedChatTab('a', null, 'b')
    expect(restarted.$sessionTiles.get().map(tile => tile.storedSessionId)).toEqual(['a'])
  })

  it('stays closed once the user closed it', () => {
    noteChatMessaged('a')
    forgetMessagedChat('a')
    switchMain('a', 'b')
    expect(openTabs()).toEqual([])
  })

  it('keeps an agent chat under its agent', () => {
    const ownerRoute = { connectionId: 'local', profile: 'helper' }
    setSessionTileWorkspaceScope('bot', { ownerRoute, workspaceMode: 'bots', workspaceOwnerKey: 'k', workspaceTabTitle: 'Helper' })
    noteChatMessaged('bot')
    switchMain('bot', 'b')
    expect($sessionTiles.get()[0]).toMatchObject({ ownerRoute, storedSessionId: 'bot', workspaceMode: 'bots', workspaceTabTitle: 'Helper' })
  })

  it('leaves a chat the user moved to a split where it is', () => {
    noteChatMessaged('a')
    $sessionTiles.set([{ dir: 'right', storedSessionId: 'a', workspaceMode: 'sessions' }])
    keepMessagedChatTab('a', null, null)
    expect($sessionTiles.get()).toHaveLength(1)
    expect($sessionTiles.get()[0]?.dir).toBe('right')
  })

  it('leaves classic as it was', () => {
    $shellChoice.set(false)
    noteChatMessaged('a')
    switchMain('a', 'b')
    expect(openTabs()).toEqual([])
  })
})
