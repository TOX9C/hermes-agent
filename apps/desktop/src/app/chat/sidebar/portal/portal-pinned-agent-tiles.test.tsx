// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { StableNavigateProvider } from '@/app/stable-navigate'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { $botMeta, $lastRoster } from '@/plugins/hermes-bots/data'
import { $portalPinnedAgents, setPortalAgentPinned } from '@/store/agent-sidebar-preferences'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $fleetRoster } from '@/store/fleet-roster'
import { stubMenuDomApis } from '@/test/jsdom'

import type { SimplifiedAgent } from '../use-simplified-agents'

import { useNewAgentOffers } from './new-agent-offers'
import { PortalAgentGroups } from './portal-agent-groups'
import { PortalOrphanPinnedChats } from './portal-pinned-agent-tiles'

/** A real-shaped pointer event: primary, left button, mouse, with coordinates. */
function pointer(type: string, target: EventTarget, clientX: number, clientY: number) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, cancelable: true, clientX, clientY })
  Object.assign(event, { isPrimary: true, pointerId: 1, pointerType: 'mouse' })
  act(() => {
    target.dispatchEvent(event)
  })
}

/** jsdom has no layout: say which element sits under the pointer. */
function hitTest(element: Element) {
  document.elementFromPoint = () => element
}

const makeAgent = (profile: string, label: string, connectionId = 'studio'): SimplifiedAgent => ({
  connectionId,
  gateway: connectionId,
  id: JSON.stringify([connectionId, profile]),
  label,
  profile
})

function GroupsHarness({
  agents,
  onOpenAgent = () => {}
}: {
  agents: SimplifiedAgent[]
  onOpenAgent?: (agent: SimplifiedAgent) => void
}) {
  const agentData = { agents, owner: 'studio', sessionsByAgent: new Map<string, SessionInfo[]>() }
  const offers = useNewAgentOffers(agentData)

  return (
    <MemoryRouter>
      <StableNavigateProvider>
        <RootTooltipProvider>
          <PortalAgentGroups
            agents={agentData}
            allSessions={[]}
            expanded={{}}
            newAgent={offers}
            onNewAgent={() => {}}
            onOpenAgent={onOpenAgent}
            onResumeSession={() => {}}
            onToggle={() => {}}
            pending={null}
            query=""
            renderSessions={() => null}
            scrollRef={{ current: null }}
          />
        </RootTooltipProvider>
      </StableNavigateProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  stubMenuDomApis()
  document.elementFromPoint = () => null
  window.localStorage.clear()
  $portalPinnedAgents.set([])
  $botMeta.set({})
  $lastRoster.set([])
  $fleetRoster.set(null)
  $connectionsRegistry.set(null)
})

afterEach(() => {
  cleanup()
  $portalPinnedAgents.set([])
  $botMeta.set({})
  $lastRoster.set([])
})

describe('PortalPinnedAgentTiles and PortalAgentGroups integration', () => {
  it('moves an agent between the list and tiles on pin/unpin and shortens its tile label', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    const mochi = makeAgent('mochi', 'Mochi · General helper')

    const { container } = render(<GroupsHarness agents={[poteto, mochi]} />)

    expect(container.querySelector('[data-slot="pinned-agent-tiles"]')).toBeNull()
    expect(container.querySelectorAll('[data-slot="agent-heading"]')).toHaveLength(2)

    act(() => setPortalAgentPinned({ connectionId: 'studio', profile: 'poteto' }, true))

    const tiles = container.querySelector<HTMLElement>('[data-slot="pinned-agent-tiles"]')
    expect(tiles).not.toBeNull()
    expect(within(tiles!).getByRole('button', { name: 'Poteto · Personal assistant' }).textContent).toBe('Poteto')
    expect(container.querySelectorAll('[data-slot="agent-heading"]')).toHaveLength(2)
    expect(container.querySelector('[data-slot="agent-heading"]')?.textContent).toContain('Poteto')
    expect(screen.getByRole('group', { name: 'Mochi · General helper · studio' })).toBeTruthy()

    act(() => setPortalAgentPinned({ connectionId: 'studio', profile: 'poteto' }, false))

    expect(container.querySelector('[data-slot="pinned-agent-tiles"]')).toBeNull()
    expect(container.querySelectorAll('[data-slot="agent-heading"]')).toHaveLength(2)
  })

  it('unions generic pins with Bot Mode pins without duplicating tiles', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    $lastRoster.set([{ connectionId: 'studio', name: 'poteto' } as never])
    $botMeta.set({ 'studio::poteto': { pinned: true } })
    $portalPinnedAgents.set([JSON.stringify(['studio', 'poteto'])])

    const { container } = render(<GroupsHarness agents={[poteto]} />)
    const tiles = container.querySelector<HTMLElement>('[data-slot="pinned-agent-tiles"]')
    expect(tiles).not.toBeNull()
    expect(within(tiles!).getAllByRole('button')).toHaveLength(1)
    expect(container.querySelectorAll('[data-slot="agent-heading"]')).toHaveLength(1)
  })

  it('does not invoke the settings handler when clicking a pinned tile', () => {
    const onOpenSettings = vi.fn()
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    $portalPinnedAgents.set([JSON.stringify(['studio', 'poteto'])])

    const { container } = render(<GroupsHarness agents={[poteto]} onOpenAgent={onOpenSettings} />)
    const tiles = container.querySelector<HTMLElement>('[data-slot="pinned-agent-tiles"]')
    fireEvent.click(within(tiles!).getByRole('button', { name: 'Poteto · Personal assistant' }))

    expect(onOpenSettings).not.toHaveBeenCalled()
  })

  it('lifts an agent past the drag threshold and pins it when released over the drop zone', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    const mochi = makeAgent('mochi', 'Mochi · General helper')
    const { container } = render(<GroupsHarness agents={[poteto, mochi]} />)
    const heading = container.querySelectorAll<HTMLElement>('[data-slot="agent-heading"]')[0]

    pointer('pointerdown', heading, 100, 100)
    // Under the threshold the press stays the row's click: nothing lifts.
    pointer('pointermove', window, 102, 102)
    expect(container.querySelector('[data-slot="pinned-agent-drop-zone"]')).toBeNull()

    pointer('pointermove', window, 100, 130)
    const dropZone = container.querySelector<HTMLElement>('[data-slot="pinned-agent-drop-zone"]')
    expect(dropZone).not.toBeNull()

    hitTest(dropZone!)
    pointer('pointermove', window, 100, 40)
    pointer('pointerup', window, 100, 40)

    expect($portalPinnedAgents.get()).toContain(JSON.stringify(['studio', 'poteto']))
    expect(container.querySelector('[data-slot="pinned-agent-tiles"]')).not.toBeNull()
  })

  it('unpins a tile dragged out onto the agent list', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    const mochi = makeAgent('mochi', 'Mochi · General helper')
    $portalPinnedAgents.set([JSON.stringify(['studio', 'poteto'])])

    const { container } = render(<GroupsHarness agents={[poteto, mochi]} />)
    const tiles = container.querySelector<HTMLElement>('[data-slot="pinned-agent-tiles"]')!
    const tile = within(tiles).getByRole('button', { name: 'Poteto · Personal assistant' })
    const list = container.querySelector<HTMLElement>('[data-slot="agent-groups-list"]')!

    pointer('pointerdown', tile, 50, 50)
    hitTest(list)
    pointer('pointermove', window, 50, 200)
    pointer('pointerup', window, 50, 200)

    expect($portalPinnedAgents.get()).not.toContain(JSON.stringify(['studio', 'poteto']))
    expect(container.querySelector('[data-slot="pinned-agent-tiles"]')).toBeNull()
  })

  it('a short press does not start a drag or pin anything', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    const { container } = render(<GroupsHarness agents={[poteto]} />)
    const heading = container.querySelector<HTMLElement>('[data-slot="agent-heading"]')!

    pointer('pointerdown', heading, 10, 10)
    pointer('pointermove', window, 12, 11)
    pointer('pointerup', window, 12, 11)

    expect($portalPinnedAgents.get()).toEqual([])
    expect(document.querySelector('[data-slot="portal-agent-drag-ghost"]')).toBeNull()
  })
})

describe('PortalOrphanPinnedChats', () => {
  it('renders compact rows with no header for orphan pinned chats', () => {
    const session = {
      connection_id: 'studio',
      id: 'inbox-1',
      profile: 'poteto',
      title: 'Agent Inbox'
    } as SessionInfo

    const { container } = render(<PortalOrphanPinnedChats onResume={() => {}} sessions={[session]} />)
    const block = container.querySelector('[data-slot="orphan-pinned-chats"]')
    expect(block).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Agent Inbox' })).toBeTruthy()
    expect(container.querySelector('.portal-section-header')).toBeNull()
  })

  it('activates the Bible Strong avatar while hovering or focusing an orphan pinned chat row or pinned tile', () => {
    const poteto = makeAgent('poteto', 'Poteto · Personal assistant')
    const session = {
      connection_id: 'studio',
      id: 'inbox-1',
      profile: 'poteto',
      title: 'Agent Inbox'
    } as SessionInfo
    $portalPinnedAgents.set([JSON.stringify(['studio', 'poteto'])])

    const tilesView = render(<GroupsHarness agents={[poteto]} />)
    const tiles = tilesView.container.querySelector<HTMLElement>('[data-slot="pinned-agent-tiles"]')!
    const tile = within(tiles).getByRole('button', { name: 'Poteto · Personal assistant' })
    const tileAvatar = tile.querySelector<HTMLElement>('[data-slot="bible-strong-avatar"]')!

    expect(tileAvatar.getAttribute('data-motion-active')).toBeNull()
    fireEvent.pointerEnter(tile)
    expect(tileAvatar.getAttribute('data-motion-active')).toBe('true')
    fireEvent.pointerLeave(tile)
    expect(tileAvatar.getAttribute('data-motion-active')).toBeNull()
    fireEvent.focus(tile)
    expect(tileAvatar.getAttribute('data-motion-active')).toBe('true')
    fireEvent.blur(tile)
    expect(tileAvatar.getAttribute('data-motion-active')).toBeNull()

    tilesView.unmount()

    const orphanView = render(<PortalOrphanPinnedChats onResume={() => {}} sessions={[session]} />)
    const orphanRow = screen.getByRole('button', { name: /Agent Inbox/ })
    const orphanAvatar = orphanRow.querySelector<HTMLElement>('[data-slot="bible-strong-avatar"]')!

    expect(orphanAvatar.getAttribute('data-motion-active')).toBeNull()
    fireEvent.pointerEnter(orphanRow)
    expect(orphanAvatar.getAttribute('data-motion-active')).toBe('true')
    fireEvent.pointerLeave(orphanRow)
    expect(orphanAvatar.getAttribute('data-motion-active')).toBeNull()
    fireEvent.focus(orphanRow)
    expect(orphanAvatar.getAttribute('data-motion-active')).toBe('true')
    fireEvent.blur(orphanRow)
    expect(orphanAvatar.getAttribute('data-motion-active')).toBeNull()
    orphanView.unmount()
  })
})
