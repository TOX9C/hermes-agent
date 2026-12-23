import { useStore } from '@nanostores/react'
import { Component, type RefObject } from 'react'

import { useSessionView } from '@/app/chat/session-view'
import { usePortalShell } from '@/store/shell-variant'

import { SESSION_SWITCHING_ATTRIBUTE } from './session-switching'

/** Longest a finished screen stands in for a chat still loading. Past it the
 *  load is slow enough that an empty pane, then the spinner, is the truth. */
export const HELD_SCREEN_MAX_MS = 700

/** Would play sound, or load a page again, as a second live copy. */
const LIVE_MEDIA = 'audio, embed, iframe, object, video, webview'

interface ScreenHolderProps {
  /** Off where no switch mask hides the incoming rows: the two would overlap. */
  enabled: boolean
  messagesEmpty: boolean
  mounted: boolean
  scrollRef: RefObject<HTMLElement | null>
  sessionKey: string | null | undefined
  sessionLoading: boolean
}

/** A still copy of what the viewport shows: rows off screen keep only their height. */
export function copyScreen(viewport: HTMLElement): HTMLElement {
  const screen = viewport.getBoundingClientRect()
  const rows = [...viewport.querySelectorAll<HTMLElement>('[data-slot="aui_message-group"]')]
  const boxes = new Map(rows.map(row => [row as Node, row.getBoundingClientRect()]))

  const copy = (node: Node): Node => {
    const box = boxes.get(node)

    if (box) {
      const seen = box.bottom > screen.top && box.top < screen.bottom
      const row = node.cloneNode(seen) as HTMLElement
      row.style.contentVisibility = 'visible'

      if (!seen) {
        row.style.height = `${box.height}px`
        row.style.flexShrink = '0'
      }

      return row
    }

    // Only the way down to the rows is walked; everything beside it is copied whole.
    if (!(node instanceof HTMLElement) || !rows.some(row => node.contains(row))) {
      return node.cloneNode(true)
    }

    const parent = node.cloneNode(false) as HTMLElement
    parent.append(...[...node.childNodes].map(copy))

    return parent
  }

  const still = copy(viewport) as HTMLElement
  Object.assign(still.style, {
    height: `${viewport.offsetHeight}px`,
    left: '0',
    opacity: '1',
    position: 'absolute',
    top: '0',
    width: `${viewport.offsetWidth}px`
  })

  const held = document.createElement('div')
  held.append(still)

  // The fade under a pinned prompt lies beside the viewport, not in it.
  const edge = viewport.parentElement?.querySelector(':scope > [data-slot="aui_sticky-prompt-edge"]')

  if (edge) {
    held.append(edge.cloneNode())
  }

  for (const media of held.querySelectorAll(LIVE_MEDIA)) {
    const box = document.createElement('div')
    box.className = media.className
    media.replaceWith(box)
  }

  held.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'))
  held.setAttribute('aria-hidden', 'true')
  // A detached element cannot hold a scroll offset; `hold` applies this once it is in place.
  held.dataset.heldScreen = String(viewport.scrollTop)
  held.inert = true
  Object.assign(held.style, { inset: '0', pointerEvents: 'none', position: 'absolute' })

  return held
}

/**
 * Keeps the last screen in place while the next one is made ready.
 *
 * A switch empties the thread, mounts the incoming rows, then hides them until
 * their position settles. Those frames painted as a blank pane between two
 * chats. The copy is taken in the commit that hides or empties the thread, before
 * React touches the DOM, and goes in the frame that shows the incoming rows. A chat
 * that reloads in place keeps its own screen the same way.
 *
 * A class: only `getSnapshotBeforeUpdate` runs between render and DOM changes.
 */
class ScreenHolder extends Component<ScreenHolderProps> {
  private held: HTMLElement | null = null
  private observer: MutationObserver | null = null
  private timer = 0

  override getSnapshotBeforeUpdate(previous: ScreenHolderProps): HTMLElement | null {
    const { enabled, mounted, scrollRef, sessionKey, sessionLoading } = this.props
    const viewport = scrollRef.current
    // The load can start, and mask the old rows, a commit before the chat itself changes.
    const loads = sessionLoading && !previous.sessionLoading
    const leaves = previous.mounted && (loads || previous.sessionKey !== sessionKey || !mounted)

    // A screen already held stays: what is under it was never shown.
    if (!leaves || !enabled || !previous.enabled || this.held || !viewport || this.masked(viewport)) {
      return null
    }

    return copyScreen(viewport)
  }

  override componentDidUpdate(_previous: ScreenHolderProps, _state: unknown, copy: HTMLElement | null): void {
    const viewport = this.props.scrollRef.current

    if (copy && viewport?.parentElement) {
      this.hold(copy, viewport, viewport.parentElement)
    }

    if (this.held) {
      // After this commit's layout effects: the restore masks the new rows in one of them.
      queueMicrotask(this.releaseWhenReady)
    }
  }

  override componentWillUnmount(): void {
    this.release()
  }

  private hold(copy: HTMLElement, viewport: HTMLElement, parent: HTMLElement): void {
    const surface = viewport.closest('[data-chat-surface]')

    if (!surface || viewport.closest('[data-hud-shell]')) {
      return
    }

    parent.append(copy)
    // Hides the viewport below (redesign.css), mask or not: a chat whose rows are a commit late
    // shows its empty-chat greeting there, which would read through the copy.
    parent.setAttribute('data-screen-held', '')
    copy.firstElementChild!.scrollTop = Number(copy.dataset.heldScreen)
    this.held = copy
    this.timer = window.setTimeout(this.release, HELD_SCREEN_MAX_MS)
    this.observer = new MutationObserver(this.releaseWhenReady)
    this.observer.observe(surface, { attributeFilter: [SESSION_SWITCHING_ATTRIBUTE] })
  }

  private masked(viewport: HTMLElement): boolean {
    return Boolean(viewport.closest(`[data-chat-surface][${SESSION_SWITCHING_ATTRIBUTE}]`))
  }

  private readonly release = (): void => {
    window.clearTimeout(this.timer)
    this.observer?.disconnect()
    this.observer = null
    this.held?.parentElement?.removeAttribute('data-screen-held')
    this.held?.remove()
    this.held = null
  }

  private readonly releaseWhenReady = (): void => {
    const { enabled, messagesEmpty, mounted, scrollRef, sessionLoading } = this.props
    const viewport = scrollRef.current
    const loading = sessionLoading || !messagesEmpty

    if (!enabled || !viewport || (!this.masked(viewport) && (mounted || !loading))) {
      this.release()
    }
  }

  override render(): null {
    return null
  }
}

interface HeldScreenProps {
  mounted: boolean
  paneVisible: boolean
  scrollRef: RefObject<HTMLElement | null>
  sessionKey: string | null | undefined
  sessionLoading: boolean
}

/** The switch mask is the Portal shell's, so Classic has nothing to stand in for. */
export function HeldScreen({ paneVisible, ...props }: HeldScreenProps) {
  const portal = usePortalShell()
  const messagesEmpty = useStore(useSessionView().$messagesEmpty)

  return <ScreenHolder {...props} enabled={portal && paneVisible} messagesEmpty={messagesEmpty} />
}
