// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentOrb } from '@/components/ui/agent-orb'
import { IDLE_TURN_MS } from '@/components/ui/avatar-idle-life'
import {
  BIBLE_STRONG_CHARACTER_REGISTRY,
  BibleStrongAvatar,
  bibleStrongCharacterFor,
  mapHermesAvatarSignals
} from '@/components/ui/bible-strong-avatar'
import { $portalAgentAvatars, $portalAgentPhotos, setPortalAgentAvatar } from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

const AGENTS = [
  'default', 'chief', 'dev-1', 'dev-2', 'dev-3', 'dev-lead', 'dr-eggbot-v2', 'dusty', 'poteto', 'research', 'review',
  'uni-scout'
]

/** Longer than the turn back to the front that ends every movement. */
const REST_MS = 300

/** Longer than the pause between two frames of a moving face. */
const CALM_FRAME_MS = 30

const rest = () => act(() => void vi.advanceTimersByTime(REST_MS))

function reduceMotion() {
  const original = window.matchMedia
  window.matchMedia = ((query: string) => ({
    addEventListener: () => undefined,
    matches: query.includes('reduced-motion'),
    media: query,
    removeEventListener: () => undefined
  })) as unknown as typeof window.matchMedia

  return () => {
    window.matchMedia = original
  }
}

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
      // A working face waits on a timer between frames.
      if (active.size === 0) {
        vi.advanceTimersByTime(CALM_FRAME_MS)
      }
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
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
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

    // The agents people actually have side by side never share a face.
    const looks = AGENTS.map(profile => bibleStrongCharacterFor(profile))
    expect(new Set(looks.map(look => `${look.id}:${look.color}`)).size).toBe(AGENTS.length)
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
  })

  it('draws the picked character in the picked colour, with eyes that show on it', () => {
    setPortalAgentAvatar('writer', {
      grokbot: { character: 'nova', shape: 'drop', expression: 'calm', color: '#dbe2f5', glow: true }
    })

    const { container } = render(<AgentOrb profile="writer" size={48} />)
    const markup = container.querySelector('svg[role="img"]')?.outerHTML ?? ''

    expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-character-id')).toBe('nova')
    expect(markup).toContain('#dbe2f5')
    expect(markup).toContain('#111316')
  })

  it('uses a repository character for an ordinary profile without a legacy token', () => {
    const { container } = render(<AgentOrb profile="researcher" size={48} />)

    expect(container.querySelector('[data-slot="bible-strong-avatar"]')).toBeTruthy()
    expect(container.querySelector('[data-slot="agent-orb"]')?.getAttribute('data-avatar-index')).toBeNull()
  })

  it('rests while idle, greets once when selected, then rests again while still selected', () => {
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

      act(() => void vi.advanceTimersByTime(700))
      rest()
      expect(raf.active.size).toBe(0)
      expect(container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-motion-active')).toBeNull()
    } finally {
      raf.restore()
    }
  })

  it('still plays when the system asks for reduced motion', () => {
    const raf = installFrameStub()
    const restore = reduceMotion()

    try {
      const { rerender } = render(<BibleStrongAvatar profile="review" size={88} />)
      expect(raf.active.size).toBe(0)

      rerender(<BibleStrongAvatar hovered profile="review" size={88} />)
      expect(raf.active.size).toBe(1)
    } finally {
      restore()
      raf.restore()
    }
  })

  describe('idle life', () => {
    const moving = (container: HTMLElement) => container.querySelectorAll('[data-motion-active]').length
    let focused = true

    beforeEach(() => {
      focused = true
      vi.spyOn(window.document, 'hasFocus').mockImplementation(() => focused)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 34, 34))
    })

    afterEach(() => vi.restoreAllMocks())

    const roster = (
      <>
        <BibleStrongAvatar profile="review" size={34} />
        <BibleStrongAvatar profile="chief" size={34} />
        <BibleStrongAvatar profile="dusty" size={34} />
      </>
    )

    it('wakes resting faces one at a time, and different ones in turn', () => {
      const { container } = render(roster)
      const seen = new Set<number>()

      for (let elapsed = 0; elapsed < 60_000; elapsed += 200) {
        act(() => void vi.advanceTimersByTime(200))
        expect(moving(container)).toBeLessThanOrEqual(1)
        container
          .querySelectorAll('[data-slot="bible-strong-avatar"]')
          .forEach((face, index) => face.hasAttribute('data-motion-active') && seen.add(index))
      }

      expect(seen.size).toBe(3)
    })

    it('schedules nothing while the window is not in use, and picks up when it is again', () => {
      const { container } = render(roster)
      focused = false
      act(() => void window.dispatchEvent(new Event('blur')))
      act(() => void vi.advanceTimersByTime(IDLE_TURN_MS))
      expect(vi.getTimerCount()).toBe(0)
      expect(moving(container)).toBe(0)

      focused = true
      act(() => void window.dispatchEvent(new Event('focus')))

      for (let waited = 0; waited < 10_000 && moving(container) === 0; waited += 200) {
        act(() => void vi.advanceTimersByTime(200))
      }

      expect(moving(container)).toBe(1)
    })

    it('leaves still pictures alone', () => {
      render(<BibleStrongAvatar characterId="nova" size={34} still />)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('leaves the page idle between the frames of a moving face', () => {
    const raf = installFrameStub()

    try {
      render(<BibleStrongAvatar lifecycle="working" profile="review" size={34} />)
      act(() => void raf.flushNext(0))
      expect(raf.active.size).toBe(0)
      act(() => void vi.advanceTimersByTime(CALM_FRAME_MS))
      expect(raf.active.size).toBe(1)
    } finally {
      raf.restore()
    }
  })

  it('comes to rest facing the front, not on whatever frame it stopped at', () => {
    const raf = installFrameStub()

    try {
      const { container, rerender } = render(<BibleStrongAvatar profile="review" size={88} />)
      // React names each mount's clip paths afresh.
      const drawn = () => container.querySelector('svg[role="img"]')?.innerHTML.replace(/_r_\w+_/g, 'id')
      const opening = drawn()

      rerender(<BibleStrongAvatar lifecycle="thinking" profile="review" size={88} />)
      act(() => {
        for (let frame = 0; frame < 40; frame += 1) {
          raf.flushNext(frame * 50)
        }
      })
      expect(drawn()).not.toBe(opening)

      rerender(<BibleStrongAvatar profile="review" size={88} />)
      rest()
      expect(drawn()).toBe(opening)
      expect(raf.active.size).toBe(0)
    } finally {
      raf.restore()
    }
  })

  it('rests in one front-facing pose, whichever pose the idle clip opens on for that agent', () => {
    const heads = ['atlas', 'default', 'juniper', 'mira', 'otto'].map(profile => {
      const { container, unmount } = render(<BibleStrongAvatar characterId="cubee" profile={profile} size={34} />)
      const head = container.querySelector('[data-part="head"]')?.getAttribute('d')
      unmount()

      return head
    })

    expect(heads[0]).toBeTruthy()
    expect(new Set(heads).size).toBe(1)
  })

  it('never moves a still picture of a character', () => {
    const raf = installFrameStub()

    try {
      render(<BibleStrongAvatar characterId="nova" hovered lifecycle="working" selected size={34} still />)
      expect(raf.totalScheduled).toBe(0)
    } finally {
      raf.restore()
    }
  })

  it('pauses working avatars while offscreen and resumes when intersecting again', () => {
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
      render(<BibleStrongAvatar lifecycle="working" profile="review" size={88} />)

      expect(raf.active.size).toBe(0)

      act(() => {
        emitIntersection?.(true)
      })
      expect(raf.active.size).toBe(1)

      act(() => {
        emitIntersection?.(false)
      })
      rest()
      expect(raf.active.size).toBe(0)
    } finally {
      globalThis.IntersectionObserver = originalIntersectionObserver
      raf.restore()
    }
  })

  it('plays gestureToken as a bounded burst without latching motion', () => {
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
      rest()
      expect(raf.active.size).toBe(0)

      rerender(
        <StrictMode>
          <BibleStrongAvatar gestureToken={1} profile="review" reaction="celebrate" size={88} />
        </StrictMode>
      )

      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      rest()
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
      rest()
      expect(raf.active.size).toBe(0)
    } finally {
      raf.restore()
    }
  })

  it('decouples hover and focus, avoids tabindex focus traps, and bounds click motion', () => {
    const raf = installFrameStub()

    try {
      const { container } = render(<BibleStrongAvatar profile="review" size={88} />)
      const bridge = container.querySelector('[data-slot="bible-strong-avatar"]')!

      expect(bridge.getAttribute('tabindex')).toBeNull()
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      rest()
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
      rest()
      expect(raf.active.size).toBe(0)

      fireEvent.pointerEnter(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      fireEvent.pointerCancel(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      rest()
      expect(raf.active.size).toBe(0)

      fireEvent.click(bridge)
      expect(bridge.getAttribute('data-motion-active')).toBe('true')
      expect(raf.active.size).toBe(1)

      act(() => {
        vi.advanceTimersByTime(700)
      })
      expect(bridge.getAttribute('data-motion-active')).toBeNull()
      rest()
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

      act(() => void vi.advanceTimersByTime(700))
      rest()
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
      rest()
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
      rest()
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
      rest()
      expect(raf.active.size).toBe(0)
    } finally {
      globalThis.IntersectionObserver = originalIntersectionObserver
      window.addEventListener = originalAdd
      window.removeEventListener = originalRemove
      raf.restore()
    }
  })
})
