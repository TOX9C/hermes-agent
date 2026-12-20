import { hasNativeResizeObserver } from './native-observer'

const pending = new Map<string, string | null>()
let scheduled = false

function flush(): void {
  scheduled = false

  if (typeof document === 'undefined' || pending.size === 0) {
    pending.clear()

    return
  }

  const style = document.documentElement.style

  for (const [name, value] of pending) {
    if (value === null) {
      style.removeProperty(name)
    } else {
      style.setProperty(name, value)
    }
  }

  pending.clear()
}

/**
 * Batch `:root` CSS custom-property mutations into a single microtask in real
 * browsers so sibling `ResizeObserver` callbacks all read clean layout BEFORE
 * any `:root` write invalidates styles across the document. Runs synchronously
 * in test environments without native `ResizeObserver`.
 */
export function queueRootStyleProperty(name: string, value: string | null): void {
  if (typeof document === 'undefined') {
    return
  }

  if (!hasNativeResizeObserver()) {
    if (value === null) {
      document.documentElement.style.removeProperty(name)
    } else {
      document.documentElement.style.setProperty(name, value)
    }

    return
  }

  pending.set(name, value)

  if (!scheduled) {
    scheduled = true
    queueMicrotask(flush)
  }
}

export function clearQueuedRootStyleProperty(name: string): void {
  pending.delete(name)
}
