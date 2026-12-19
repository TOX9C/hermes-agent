// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { insertKeyAt, type PortalAgentDragSource, resolvePortalAgentDropTarget, sameDropTarget } from './portal-agent-drag'

describe('insertKeyAt', () => {
  const keys = ['lead', 'dev1', 'dev2', 'dev3']

  it('moves a key before or after another', () => {
    expect(insertKeyAt(keys, 'dev2', 'lead', 'before')).toEqual(['dev2', 'lead', 'dev1', 'dev3'])
    expect(insertKeyAt(keys, 'lead', 'dev2', 'after')).toEqual(['dev1', 'dev2', 'lead', 'dev3'])
    expect(insertKeyAt(['dev2', 'lead', 'dev1'], 'dev2', 'dev1', 'after')).toEqual(['lead', 'dev1', 'dev2'])
  })

  it('returns the same array when nothing moves or a key is unknown', () => {
    expect(insertKeyAt(keys, 'dev1', 'lead', 'after')).toBe(keys)
    expect(insertKeyAt(keys, 'dev1', 'dev1', 'before')).toBe(keys)
    expect(insertKeyAt(keys, 'ghost', 'dev1', 'before')).toBe(keys)
  })
})

describe('sameDropTarget', () => {
  it('compares targets by kind and position', () => {
    expect(sameDropTarget({ kind: 'list' }, { kind: 'list' })).toBe(true)
    expect(sameDropTarget({ key: 'a', kind: 'agent', position: 'after' }, { key: 'a', kind: 'agent', position: 'before' })).toBe(false)
    expect(sameDropTarget({ beforeOwnerKey: null, kind: 'tiles' }, null)).toBe(false)
  })
})

describe('resolvePortalAgentDropTarget across Bot Mode sections', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  /** Two named sections and Unassigned in one machine, each block laid out 100px tall. */
  function mount() {
    document.body.innerHTML = `
      <div data-slot="agent-groups-list">
        <div data-section-drop-id="eng" data-section-machine="local"><div class="portal-section-header"></div>
          <div data-agent-drag-key="a1" data-agent-drag-scope="local:eng:unpinned"><div data-slot="agent-heading"></div></div>
        </div>
        <div data-section-drop-id="rnd" data-section-machine="local"><div class="portal-section-header"></div></div>
        <div data-section-drop-id="" data-section-machine="local"><div class="portal-section-header"></div></div>
      </div>`
    const blocks = [...document.querySelectorAll<HTMLElement>('[data-section-drop-id]')]

    blocks.forEach((block, i) => {
      block.getBoundingClientRect = () => ({ bottom: i * 100 + 100, height: 100, top: i * 100 }) as DOMRect
    })

    return blocks
  }

  const agent: PortalAgentDragSource = {
    connectionId: null,
    key: 'a1',
    kind: 'agent',
    label: 'Dev 1',
    machineKey: 'local',
    ownerKey: 'o',
    profile: 'dev1',
    scope: 'local:eng:unpinned',
    sectionId: 'eng'
  }

  const at = (el: Element) => ({ elementFromPoint: () => el }) as unknown as Document

  it('files an agent held over another section, Unassigned included', () => {
    const [, random, unassigned] = mount()

    expect(resolvePortalAgentDropTarget(agent, 10, 150, at(random!))).toEqual({ kind: 'section', sectionId: 'rnd' })
    expect(resolvePortalAgentDropTarget(agent, 10, 250, at(unassigned!))).toEqual({ kind: 'section', sectionId: null })
  })

  it('never files an agent into its own section or another machine, nor a list without sections', () => {
    const [engineering, random] = mount()

    expect(resolvePortalAgentDropTarget(agent, 10, 50, at(engineering!))?.kind).not.toBe('section')
    expect(resolvePortalAgentDropTarget({ ...agent, machineKey: 'remote' }, 10, 150, at(random!))).toBeNull()
    expect(resolvePortalAgentDropTarget({ ...agent, sectionId: undefined }, 10, 150, at(random!))).toBeNull()
  })

  it('lands a dragged heading before or after the nearest named section, never on Unassigned', () => {
    const [engineering, random, unassigned] = mount()
    const section: PortalAgentDragSource = {
      connectionId: null,
      key: 'per',
      kind: 'section',
      label: 'Personal',
      ownerKey: '',
      profile: '',
      scope: 'local'
    }

    expect(resolvePortalAgentDropTarget(section, 10, 20, at(engineering!))).toEqual({
      kind: 'section-order',
      position: 'before',
      sectionId: 'eng'
    })
    expect(resolvePortalAgentDropTarget(section, 10, 180, at(random!))).toEqual({
      kind: 'section-order',
      position: 'after',
      sectionId: 'rnd'
    })
    expect(resolvePortalAgentDropTarget(section, 10, 230, at(unassigned!))).toEqual({
      kind: 'section-order',
      position: 'after',
      sectionId: 'rnd'
    })
    // Deep inside Unassigned is past every named section: no drop.
    expect(resolvePortalAgentDropTarget(section, 10, 290, at(unassigned!))).toBeNull()
    expect(resolvePortalAgentDropTarget({ ...section, key: 'eng' }, 10, 20, at(engineering!))).toBeNull()
  })
})
