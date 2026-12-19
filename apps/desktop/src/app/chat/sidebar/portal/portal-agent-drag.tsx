import { atom } from 'nanostores'
import { type PointerEvent as ReactPointerEvent, useEffect } from 'react'
import { createPortal } from 'react-dom'

import { AgentOrb } from '@/components/ui/agent-orb'
import { useStoreSelector } from '@/lib/use-session-slice'

/** How far (px) a press must travel before it becomes a drag: anything shorter stays the row's click. */
export const PORTAL_AGENT_DRAG_THRESHOLD = 5

/** The card's own verbs are never a drag handle (nor the arrow's slot, which takes the press while a
 *  search holds the arrow disabled). */
const DRAG_EXEMPT = '.portal-agent-menu-trigger, .portal-agent-new, .portal-agent-collapse, .portal-agent-collapse-hold'

export interface PortalAgentDragSource {
  /** An agent row in the list, a pinned tile above it, or a Bot Mode section heading (the whole group). */
  kind: 'agent' | 'section' | 'tile'
  /** The agent's list key (`agentKey`). */
  key: string
  /** The agent's pin key (`agentSidebarKey(agentOwner(agent))`). */
  ownerKey: string
  /** Rows reorder only among the siblings of the same run (machine, Bot Mode section, pinned/unpinned).
   *  A section's scope is its machine: headings reorder among that machine's sections. */
  scope?: string
  /** The machine an agent row lists under: it can be filed into another section of the same machine. */
  machineKey?: string
  /** The Bot Mode section an agent row sits in (null: Unassigned). Absent while the list has no sections. */
  sectionId?: null | string
  label: string
  profile: string
  connectionId: null | string
}

export type PortalAgentDropTarget =
  | { kind: 'agent'; key: string; position: 'after' | 'before' }
  | { kind: 'tiles'; beforeOwnerKey: null | string }
  | { kind: 'list' }
  /** File the agent into this Bot Mode section (null: Unassigned). */
  | { kind: 'section'; sectionId: null | string }
  /** Put the dragged section heading before or after this one. */
  | { kind: 'section-order'; sectionId: string; position: 'after' | 'before' }

export interface PortalAgentDragState {
  source: PortalAgentDragSource
  target: null | PortalAgentDropTarget
}

/** The live drag: what is lifted and where it would land. Pointer motion lives in its own atom so only
 *  the ghost re-renders per move. */
export const $portalAgentDrag = atom<null | PortalAgentDragState>(null)
export const $portalAgentDragPointer = atom<{ x: number; y: number }>({ x: 0, y: 0 })

export function sameDropTarget(a: null | PortalAgentDropTarget, b: null | PortalAgentDropTarget): boolean {
  if (a === b) {
    return true
  }

  if (!a || !b || a.kind !== b.kind) {
    return false
  }

  if (a.kind === 'agent' && b.kind === 'agent') {
    return a.key === b.key && a.position === b.position
  }

  if (a.kind === 'tiles' && b.kind === 'tiles') {
    return a.beforeOwnerKey === b.beforeOwnerKey
  }

  if (a.kind === 'section' && b.kind === 'section') {
    return a.sectionId === b.sectionId
  }

  if (a.kind === 'section-order' && b.kind === 'section-order') {
    return a.sectionId === b.sectionId && a.position === b.position
  }

  return true
}

/** Where a drop at (x, y) would land for `source`, read straight from the DOM under the pointer. */
export function resolvePortalAgentDropTarget(
  source: PortalAgentDragSource,
  x: number,
  y: number,
  doc: Document = document
): null | PortalAgentDropTarget {
  const hit = doc.elementFromPoint(x, y)

  if (!hit) {
    return null
  }

  if (source.kind === 'section') {
    return resolveSectionOrderTarget(source, hit, y)
  }

  const tiles = hit.closest('[data-slot="pinned-agent-tiles"], [data-slot="pinned-agent-drop-zone"]')

  if (tiles) {
    const others = [...tiles.querySelectorAll<HTMLElement>('[data-pinned-owner-key]')].filter(
      tile => tile.dataset.pinnedOwnerKey !== source.ownerKey
    )

    for (const tile of others) {
      const rect = tile.getBoundingClientRect()

      // Tiles wrap: a pointer above a tile's row, or left of its middle on that row, lands before it.
      if (y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2)) {
        return { kind: 'tiles', beforeOwnerKey: tile.dataset.pinnedOwnerKey ?? null }
      }
    }

    return { kind: 'tiles', beforeOwnerKey: null }
  }

  const list = hit.closest('[data-slot="agent-groups-list"]')

  if (!list) {
    return null
  }

  if (source.kind === 'tile') {
    return { kind: 'list' }
  }

  // Over another section of the same machine: file the agent there. Its own section falls through to
  // the sibling reorder below.
  const section = hit.closest<HTMLElement>('[data-section-drop-id]')

  if (
    section &&
    source.sectionId !== undefined &&
    section.dataset.sectionMachine === source.machineKey &&
    (section.dataset.sectionDropId || null) !== source.sectionId
  ) {
    return { kind: 'section', sectionId: section.dataset.sectionDropId || null }
  }

  // The nearest sibling card of the same run, measured over the whole card (heading and its chats),
  // so a drop between rows or over a card's chats still lands somewhere sensible.
  let best: { el: HTMLElement; distance: number } | null = null

  for (const card of list.querySelectorAll<HTMLElement>('[data-agent-drag-key]')) {
    if (card.dataset.agentDragScope !== source.scope) {
      continue
    }

    const rect = card.getBoundingClientRect()

    if (rect.height === 0) {
      continue
    }

    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0

    if (!best || distance < best.distance) {
      best = { distance, el: card }
    }
  }

  // Too far from every sibling (another machine's run): no drop.
  if (!best || best.distance > 24) {
    return null
  }

  const key = best.el.dataset.agentDragKey!
  const rect = best.el.getBoundingClientRect()
  const heading = best.el.querySelector<HTMLElement>('[data-slot="agent-heading"]')?.getBoundingClientRect() ?? rect
  // Over the heading the middle splits before/after; anywhere below it (its chats) is after the card.
  const position = y < heading.top + heading.height / 2 ? 'before' : 'after'

  if (key === source.key) {
    return null
  }

  return { kind: 'agent', key, position }
}

/** A dragged section heading lands before or after the nearest named section of its machine (by the
 *  block's middle). Unassigned is always last, so it is never a target. */
function resolveSectionOrderTarget(source: PortalAgentDragSource, hit: Element, y: number): null | PortalAgentDropTarget {
  const list = hit.closest('[data-slot="agent-groups-list"]')

  if (!list) {
    return null
  }

  let best: { el: HTMLElement; distance: number } | null = null

  for (const block of list.querySelectorAll<HTMLElement>('[data-section-drop-id]')) {
    if (!block.dataset.sectionDropId || block.dataset.sectionMachine !== source.scope) {
      continue
    }

    const rect = block.getBoundingClientRect()

    if (rect.height === 0) {
      continue
    }

    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0

    if (!best || distance < best.distance) {
      best = { distance, el: block }
    }
  }

  if (!best || best.distance > 48 || best.el.dataset.sectionDropId === source.key) {
    return null
  }

  const rect = best.el.getBoundingClientRect()

  return {
    kind: 'section-order',
    position: y < rect.top + rect.height / 2 ? 'before' : 'after',
    sectionId: best.el.dataset.sectionDropId!
  }
}

/** Move `fromKey` next to `toKey` (before or after it). Returns `keys` itself when nothing moves. */
export function insertKeyAt(keys: readonly string[], fromKey: string, toKey: string, position: 'after' | 'before') {
  if (fromKey === toKey || !keys.includes(fromKey) || !keys.includes(toKey)) {
    return keys as string[]
  }

  const rest = keys.filter(key => key !== fromKey)
  const index = rest.indexOf(toKey) + (position === 'after' ? 1 : 0)
  const next = [...rest.slice(0, index), fromKey, ...rest.slice(index)]

  return next.every((key, i) => key === keys[i]) ? (keys as string[]) : next
}

interface PressSession {
  dispose: () => void
}

let activePress: null | PressSession = null

function setRootFlag(name: 'portalAgentDrag' | 'portalAgentPress', value: null | string) {
  const root = document.documentElement

  if (value === null) {
    delete root.dataset[name]
  } else {
    root.dataset[name] = value
  }
}

/** Swallow the click a finished drag would otherwise deliver to the row it started on. */
function suppressNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    window.removeEventListener('click', swallow, true)
  }

  window.addEventListener('click', swallow, true)
  // A release outside the row produces no click at all: never leave the trap armed.
  window.setTimeout(() => window.removeEventListener('click', swallow, true), 0)
}

/**
 * Start tracking a press on an agent row or pinned tile. Nothing happens until the pointer travels
 * PORTAL_AGENT_DRAG_THRESHOLD px; a shorter press stays the element's own click. Past it the row
 * lifts (ghost under the pointer, grabbing cursor), the drop target is read live from the DOM, and
 * the release calls `onDrop` and swallows the click. Escape, blur or pointercancel put it back.
 *
 * Pointer-driven on purpose: Chromium aborts a native HTML5 drag when the layout under the press
 * shifts during dragstart (the drop frame that opens above the list does exactly that), and a
 * native drag cannot show a grabbing cursor or a lifted row.
 */
export function beginPortalAgentPress(
  event: ReactPointerEvent<HTMLElement>,
  source: PortalAgentDragSource,
  onDrop: (source: PortalAgentDragSource, target: PortalAgentDropTarget) => void
): void {
  if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch') {
    return
  }

  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
    return
  }

  if ((event.target as Element | null)?.closest?.(DRAG_EXEMPT)) {
    return
  }

  activePress?.dispose()

  const element = event.currentTarget
  const pointerId = event.pointerId
  const startX = event.clientX
  const startY = event.clientY
  let dragging = false

  setRootFlag('portalAgentPress', source.kind)

  const lift = (x: number, y: number) => {
    dragging = true
    setRootFlag('portalAgentPress', null)
    setRootFlag('portalAgentDrag', source.kind)
    window.getSelection()?.removeAllRanges()

    try {
      element.setPointerCapture(pointerId)
    } catch {
      // The element may already be gone; window listeners still carry the drag.
    }

    $portalAgentDragPointer.set({ x, y })
    $portalAgentDrag.set({ source, target: resolvePortalAgentDropTarget(source, x, y) })
  }

  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) {
      return
    }

    if (!dragging) {
      if (Math.hypot(move.clientX - startX, move.clientY - startY) < PORTAL_AGENT_DRAG_THRESHOLD) {
        return
      }

      lift(move.clientX, move.clientY)

      return
    }

    move.preventDefault()
    $portalAgentDragPointer.set({ x: move.clientX, y: move.clientY })

    const target = resolvePortalAgentDropTarget(source, move.clientX, move.clientY)
    const current = $portalAgentDrag.get()

    if (current && !sameDropTarget(current.target, target)) {
      $portalAgentDrag.set({ ...current, target })
    }
  }

  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== pointerId) {
      return
    }

    const wasDragging = dragging
    const target = wasDragging ? resolvePortalAgentDropTarget(source, up.clientX, up.clientY) : null
    dispose()

    if (!wasDragging) {
      return
    }

    suppressNextClick()

    if (target) {
      onDrop(source, target)
    }
  }

  const onKey = (key: KeyboardEvent) => {
    if (key.key === 'Escape' && dragging) {
      key.preventDefault()
      key.stopPropagation()
      dispose()
    }
  }

  const cancel = () => dispose()

  function dispose() {
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', cancel, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('blur', cancel)

    try {
      if (element.hasPointerCapture?.(pointerId)) {
        element.releasePointerCapture(pointerId)
      }
    } catch {
      // Already released.
    }

    setRootFlag('portalAgentPress', null)
    setRootFlag('portalAgentDrag', null)

    if (dragging) {
      $portalAgentDrag.set(null)
    }

    if (activePress === session) {
      activePress = null
    }
  }

  const session: PressSession = { dispose }
  activePress = session

  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', cancel, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('blur', cancel)
}

/** Whether `key`'s row or tile is the one lifted. */
export function usePortalAgentDragSource(kind: PortalAgentDragSource['kind'], key: string): boolean {
  return useStoreSelector($portalAgentDrag, drag => drag?.source.kind === kind && drag.source.key === key)
}

/** The drop line this card shows: 'before' / 'after' while a sibling would land next to it. */
export function usePortalAgentDropIndicator(key: string): 'after' | 'before' | null {
  return useStoreSelector($portalAgentDrag, drag =>
    drag?.target?.kind === 'agent' && drag.target.key === key ? drag.target.position : null
  )
}

/** How a section block reads under a drag: 'into' while an agent would be filed there, or the edge a
 *  dragged heading would land on. */
export function usePortalSectionDropState(sectionId: null | string): 'after' | 'before' | 'into' | null {
  return useStoreSelector($portalAgentDrag, drag => {
    const target = drag?.target

    if (target?.kind === 'section' && target.sectionId === sectionId) {
      return 'into'
    }

    return target?.kind === 'section-order' && target.sectionId === sectionId ? target.position : null
  })
}

/** The lifted row or tile that follows the pointer while a drag is live. */
export function PortalAgentDragGhost() {
  const drag = useStoreSelector($portalAgentDrag, value => value?.source ?? null)
  const pointer = useStoreSelector($portalAgentDragPointer, value => value)

  // A ghost left over by an unmount mid-drag must not outlive the list.
  useEffect(() => () => $portalAgentDrag.set(null), [])

  if (!drag || typeof document === 'undefined') {
    return null
  }

  const name = drag.label.split(' · ', 1)[0]?.trim() || drag.label

  return createPortal(
    <div
      aria-hidden
      className="portal-agent-drag-ghost"
      data-kind={drag.kind}
      data-slot="portal-agent-drag-ghost"
      style={{ transform: `translate3d(${Math.round(pointer.x)}px, ${Math.round(pointer.y)}px, 0)` }}
    >
      <div className="portal-agent-drag-ghost-card">
        {drag.kind !== 'section' && (
          <AgentOrb connectionId={drag.connectionId} profile={drag.profile} size={drag.kind === 'tile' ? 40 : 28} />
        )}
        <span className="portal-agent-drag-ghost-name">{drag.kind === 'tile' ? name : drag.label}</span>
      </div>
    </div>,
    document.body
  )
}
