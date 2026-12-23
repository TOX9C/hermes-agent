// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { type ThreadScrollState } from '@/store/thread-scroll'

import { coversRestoredScreen } from './use-cover-restored-screen'

function viewport(scrollHeight: number, clientHeight = 600): HTMLElement {
  const element = document.createElement('div')
  Object.defineProperties(element, { clientHeight: { value: clientHeight }, scrollHeight: { value: scrollHeight } })

  return element
}

const BOTTOM: ThreadScrollState = { kind: 'bottom' }

describe('coversRestoredScreen', () => {
  it('rejects a tail that leaves the screen part empty', () => {
    expect(coversRestoredScreen(viewport(600), BOTTOM)).toBe(false)
    expect(coversRestoredScreen(viewport(1200), BOTTOM)).toBe(true)
  })

  it('rejects rows that end below the reading position', () => {
    expect(coversRestoredScreen(viewport(2000), { fromBottom: 3000, kind: 'offset' })).toBe(false)
    expect(coversRestoredScreen(viewport(5000), { fromBottom: 3000, kind: 'offset' })).toBe(true)
  })

  it('waits for the saved reply itself, whatever height the placeholders claim', () => {
    const target: ThreadScrollState = { anchor: { rowId: 7, y: 40 }, fromBottom: 1000, kind: 'offset' }

    expect(coversRestoredScreen(viewport(50_000), target)).toBe(false)
  })

  it('never grows a pane that has no box', () => {
    expect(coversRestoredScreen(viewport(0, 0), BOTTOM)).toBe(true)
  })
})
