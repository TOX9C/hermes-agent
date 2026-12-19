/**
 * The document-level boot shell is owned by index.html until the renderer has
 * a real surface to take over. Keeping its teardown in one place prevents the
 * static shell and the React connecting overlay from being visible together.
 */
export const BOOT_SHELL_ID = 'hermes-boot-shell'
export const BOOT_SHELL_RETAIN_ATTR = 'data-hermes-boot-shell-retain'

export function retainBootShell(): void {
  if (typeof document === 'undefined') {
    return
  }

  document.documentElement.setAttribute(BOOT_SHELL_RETAIN_ATTR, '')
}

export function isBootShellRetained(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(BOOT_SHELL_RETAIN_ATTR)
}

export function removeBootShell(): boolean {
  if (typeof document === 'undefined') {
    return false
  }

  const shell = document.getElementById(BOOT_SHELL_ID)

  if (!shell) {
    return false
  }

  shell.remove()
  document.documentElement.removeAttribute('data-hermes-boot-shell')
  document.documentElement.removeAttribute(BOOT_SHELL_RETAIN_ATTR)

  return true
}

/**
 * Release the document shell only after the renderer has had two paint opportunities to commit its
 * first usable surface. Boot completion can arrive before the route shell paints, and removing the
 * document shell synchronously exposes the empty portal frame for a few frames during reload.
 */
export function releaseBootShellAfterPaint(): () => void {
  if (typeof window === 'undefined') {
    removeBootShell()
    return () => {}
  }

  let firstFrame = 0
  let secondFrame = 0
  let cancelled = false

  firstFrame = window.requestAnimationFrame(() => {
    if (cancelled) {
      return
    }

    secondFrame = window.requestAnimationFrame(() => {
      if (!cancelled) {
        removeBootShell()
      }
    })
  })

  return () => {
    cancelled = true
    window.cancelAnimationFrame(firstFrame)
    if (secondFrame) {
      window.cancelAnimationFrame(secondFrame)
    }
  }
}
