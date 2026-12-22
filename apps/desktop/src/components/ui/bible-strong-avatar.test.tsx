// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentOrb } from '@/components/ui/agent-orb'
import {
  BIBLE_STRONG_CHARACTER_REGISTRY,
  BibleStrongAvatar,
  bibleStrongCharacterFor,
  mapHermesAvatarSignals
} from '@/components/ui/bible-strong-avatar'
import { $portalAgentAvatars, $portalAgentPhotos, setPortalAgentAvatar } from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

function installFrameStub() {
  let nextId = 0
  let totalScheduled = 0
  const active = new Map<number, FrameRequestCallback>()
  const originalRaf = window.requestAnimationFrame
  const originalCancel = window.cancelAnimationFrame

  window.requestAnimationFrame = callback => {
    nextId += 1
    totalScheduled += 1
    active.set(nextId, callback)
    return nextId
  }
  window.cancelAnimationFrame = id => {
    active.delete(id)
  }

  return {
    active,
    get totalScheduled() {
      return totalScheduled
    },
    flushNext(timestamp: number) {
      const next = active.entries().next().value
      if (!next) {
        return false
      }
      const [id, callback] = next
      active.delete(id)
      callback(timestamp)
      return true
    },
    restore() {
      window.requestAnimationFrame = originalRaf
      window.cancelAnimationFrame = originalCancel
    }
  }
}

beforeEach(() => {
  window.localStorage.clear()
  $portalAgentAvatars.set({})
  $portalAgentPhotos.set({})
  $profileColors.set({})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Bible Strong avatar bridge', () => {
  it('normalizes the repository character files into the typed registry', () => {
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.strobi.name).toBe('Strobi')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.freddy.name).toBe('Freddy')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.citrus.name).toBe('Citrus')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.nova.name).toBe('Nova')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY['grok-bot'].name).toBe('Grok bot')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.sunee.name).toBe('Sunee')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.kirby.name).toBe('Kirby')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.cloudee.name).toBe('Cloudee')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.cubee.name).toBe('Cubee')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.onee.name).toBe('Onee')
    expect(BIBLE_STRONG_CHARACTER_REGISTRY.strobi.body.primary.type).toBe('sphere')

    expect(bibleStrongCharacterFor('default')).toMatchObject({
      id: 'strobi',
      character: BIBLE_STRONG_CHARACTER_REGISTRY.strobi
    })
    expect(bibleStrongCharacterFor('Chief of Staff').id).toBe('onee')
    expect(bibleStrongCharacterFor('Yolk').id).toBe('cubee')
    expect(bibleStrongCharacterFor('Dusty').id).toBe('cloudee')
    expect(
      new Set(
        ['Poteto', 'Chief of Staff', 'Yolk', 'Mochi', 'Dusty', 'Research', 'Review', 'Hoot'].map(
          profile => bibleStrongCharacterFor(profile).id
        )
      ).size
    ).toBe(8)
    expect(bibleStrongCharacterFor('same-profile')).toEqual(bibleStrongCharacterFor('same-profile'))
  })

  it('maps Hermes lifecycle and reactions to catalogue states and gestures', () => {
    expect(mapHermesAvatarSignals('working')).toEqual({ state: 'working', gesture: null })
    expect(mapHermesAvatarSignals('idle', 'success')).toEqual({ state: 'finished', gesture: 'bounce' })
    expect(mapHermesAvatarSignals('unknown lifecycle', 'celebrate')).toEqual({
      state: 'celebrate',
      gesture: 'spin'
    })
    expect(mapHermesAvatarSignals('unknown lifecycle', 'unknown reaction')).toEqual({
      state: 'idle',
      gesture: null
    })
  })

  it('renders the reference runtime through AgentOrb when the animated avatar path is selected', () => {
    setPortalAgentAvatar('writer', {
      grokbot: { shape: 'drop', expression: 'curious', color: '#ef4444', glow: true }
    })

    const { container } = render(
      <AgentOrb gestureToken={1} mood="working" profile="writer" reaction="success" size={48} />
    )

    const bridge = container.querySelector('[data-slot="bible-strong-avatar"]')
    expect(bridge?.getAttribute('data-runtime-marker')).toBe('bible-strong')
    expect(bridge?.getAttribute('data-character-id')).toBeTruthy()
    expect(bridge?.getAttribute('data-state')).toBe('finished')
    expect(container.querySelector('[data-slot="agent-orb"]')?.getAttribute('data-bible-strong')).toBe('true')

    const runtime = container.querySelector('svg[role="img"]')
    expect(runtime).toBeTruthy()
    expect(runtime?.querySelector('[data-part="body"]')).toBeTruthy()
    expect(container.querySelector('[data-slot="grokbot-avatar"]')?.getAttribute('data-grokbot-shape')).toBe('drop')
  })

  it('uses a repository character for an ordinary profile without a legacy token', () => {
    const { container } = render(<AgentOrb profile="researcher" size={48} />)

    expect(container.querySelector('[data-slot="bible-strong-avatar"]')).toBeTruthy()
    expect(container.querySelector('[data-slot="agent-orb"]')?.getAttribute('data-avatar-index')).toBeNull()
  })

  it('keeps idle avatars paused and wakes the published runtime when selected onscreen', () => {
    const raf = installFrameStub()

    try {
      const { container, rerender } = render(<BibleStrongAvatar profile="review" size={88} />)

      expect(raf.totalScheduled).toBe(0)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBeNull()

      rerender(<BibleStrongAvatar profile="review" selected size={88} />)

      expect(raf.active.size).toBe(1)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBe(
        'true'
      )

      act(() => {
        raf.flushNext(0)
      })
      const firstFrame = container.querySelector('[data-part="head"]')?.getAttribute('d')

      act(() => {
        raf.flushNext(1000)
      })
      const secondFrame = container.querySelector('[data-part="head"]')?.getAttribute('d')

      expect(firstFrame).toBeTruthy()
      expect(secondFrame).toBeTruthy()
      expect(secondFrame).not.toBe(firstFrame)

      rerender(<BibleStrongAvatar profile="review" selected={false} size={88} />)
      expect(raf.active.size).toBe(0)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBeNull()
    } finally {
      raf.restore()
    }
  })

  it('allows explicit selection to animate even when the system requests reduced motion', () => {
    const raf = installFrameStub()
    const originalMatchMedia = window.matchMedia
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia

    try {
      render(<BibleStrongAvatar profile="review" selected size={88} />)

      expect(raf.totalScheduled).toBeGreaterThan(0)
      expect(raf.active.size).toBe(1)
    } finally {
      window.matchMedia = originalMatchMedia
      raf.restore()
    }
  })

  it('pauses selected avatars while offscreen and resumes when intersecting again', () => {
    const raf = installFrameStub()
    const originalIntersectionObserver = globalThis.IntersectionObserver
    let emitIntersection: ((isIntersecting: boolean) => void) | undefined

    globalThis.IntersectionObserver = class {
      constructor(private readonly callback: IntersectionObserverCallback) {
        emitIntersection = isIntersecting => {
          this.callback(
            [{ isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver
          )
        }
      }

      observe() {
        emitIntersection?.(false)
      }

      disconnect() {
        // No observer resources are allocated by the test double.
      }
    } as unknown as typeof IntersectionObserver

    try {
      render(<BibleStrongAvatar profile="review" selected size={88} />)

      expect(raf.active.size).toBe(0)

      act(() => {
        emitIntersection?.(true)
      })
      expect(raf.active.size).toBe(1)

      act(() => {
        emitIntersection?.(false)
      })
      expect(raf.active.size).toBe(0)
    } finally {
      globalThis.IntersectionObserver = originalIntersectionObserver
      raf.restore()
    }
  })

  it('plays gestureToken as a bounded burst without latching motion', () => {
    vi.useFakeTimers()
    const raf = installFrameStub()

    try {
      const { container, rerender } = render(
        <StrictMode>
          <BibleStrongAvatar gestureToken={1} profile="review" reaction="success" size={88} />
        </StrictMode>
      )
      const bridge = container.querySelector('[data-slot="bible-strong-avatar"]')!

      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      act(() => {
        vi.advanceTimersByTime(700)
      })

      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)

      rerender(
        <StrictMode>
          <BibleStrongAvatar gestureToken={1} profile="review" reaction="celebrate" size={88} />
        </StrictMode>
      )

      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)

      rerender(
        <StrictMode>
          <BibleStrongAvatar gestureToken={2} profile="review" reaction="celebrate" size={88} />
        </StrictMode>
      )

      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      act(() => {
        vi.advanceTimersByTime(700)
      })
      expect(bridge.getAttribute('data-motion-active')).toBe('true')

      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)
    } finally {
      raf.restore()
    }
  })

  it('decouples hover and focus, avoids tabindex focus traps, and bounds click motion', () => {
    vi.useFakeTimers()
    const raf = installFrameStub()

    try {
      const { container } = render(<BibleStrongAvatar profile="review" size={88} />)
      const bridge = container.querySelector('[data-slot="bible-strong-avatar"]')!

      expect(bridge.getAttribute('tabindex')).toBeNull()
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)

      fireEvent.pointerEnter(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      fireEvent.focus(bridge)
      fireEvent.pointerLeave(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      fireEvent.blur(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)

      fireEvent.pointerEnter(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      fireEvent.pointerCancel(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)

      fireEvent.click(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      act(() => {
        vi.advanceTimersByTime(700)
      })
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)
    } finally {
      raf.restore()
    }
  })

  it('disables global pointermove listeners for tiny or unsized passive chrome', () => {
    const raf = installFrameStub()
    const originalAdd = window.addEventListener.bind(window)
    const originalRemove = window.removeEventListener.bind(window)
    const activePointerMove = new Set<EventListenerOrEventListenerObject>()

    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'pointermove') {
        activePointerMove.add(listener)
      }
      return originalAdd(type, listener, options)
    }) as typeof window.addEventListener
    window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (type === 'pointermove') {
        activePointerMove.delete(listener)
      }
      return originalRemove(type, listener, options)
    }) as typeof window.removeEventListener

    try {
      const tiny = render(<AgentOrb profile="review" selected size={16} />)
      expect(activePointerMove.size).toBe(0)
      tiny.unmount()

      const unsized = render(<AgentOrb profile="review" selected />)
      expect(activePointerMove.size).toBe(0)
      unsized.unmount()

      const hero = render(<AgentOrb profile="review" selected size={88} />)
      expect(activePointerMove.size).toBe(1)

      hero.rerender(<AgentOrb profile="review" selected={false} size={88} />)
      expect(activePointerMove.size).toBe(0)
    } finally {
      window.addEventListener = originalAdd
      window.removeEventListener = originalRemove
      raf.restore()
    }
  })

  it('supports enclosing row hover/focus props without losing local interaction, offscreen pausing, or pointer gating', () => {
    const raf = installFrameStub()
    const originalIntersectionObserver = globalThis.IntersectionObserver
    const originalAdd = window.addEventListener.bind(window)
    const originalRemove = window.removeEventListener.bind(window)
    const activePointerMove = new Set<EventListenerOrEventListenerObject>()
    let emitIntersection: ((isIntersecting: boolean) => void) | undefined

    globalThis.IntersectionObserver = class {
      constructor(private readonly callback: IntersectionObserverCallback) {
        emitIntersection = isIntersecting => {
          this.callback(
            [{ isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver
          )
        }
      }

      observe() {
        emitIntersection?.(true)
      }

      disconnect() {
        // No observer resources are allocated by the test double.
      }
    } as unknown as typeof IntersectionObserver
    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'pointermove') {
        activePointerMove.add(listener)
      }
      return originalAdd(type, listener, options)
    }) as typeof window.addEventListener
    window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (type === 'pointermove') {
        activePointerMove.delete(listener)
      }
      return originalRemove(type, listener, options)
    }) as typeof window.removeEventListener

    try {
      const { container, rerender } = render(<AgentOrb profile="review" />)
      const bridge = container.querySelector('[data-slot="bible-strong-avatar"]')!

      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)
      expect(activePointerMove.size).toBe(0)

      rerender(<AgentOrb hovered profile="review" />)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)
      expect(activePointerMove.size).toBe(0)

      fireEvent.pointerEnter(bridge)
      fireEvent.pointerLeave(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      act(() => {
        emitIntersection?.(false)
      })
      expect(raf.active.size).toBe(0)

      act(() => {
        emitIntersection?.(true)
      })
      expect(raf.active.size).toBe(1)

      rerender(<AgentOrb focused hovered={false} profile="review" />)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      rerender(<AgentOrb focused={false} hovered={false} profile="review" />)
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)
    } finally {
      globalThis.IntersectionObserver = originalIntersectionObserver
      window.addEventListener = originalAdd
      window.removeEventListener = originalRemove
      raf.restore()
    }
  })

  it('allows explicit row hover to animate under reduced motion while keeping idle paused', () => {
    const raf = installFrameStub()
    const originalMatchMedia = window.matchMedia
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia

    try {
      const { container, rerender } = render(<AgentOrb profile="review" size={44} />)
      expect(raf.totalScheduled).toBe(0)
      expect(raf.active.size).toBe(0)

      rerender(<AgentOrb hovered profile="review" size={44} />)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBe(
        'true'
      )
      expect(raf.active.size).toBe(1)

      rerender(<AgentOrb hovered={false} profile="review" size={44} />)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBeNull()
      expect(raf.active.size).toBe(0)
    } finally {
      window.matchMedia = originalMatchMedia
      raf.restore()
    }
  })
})
