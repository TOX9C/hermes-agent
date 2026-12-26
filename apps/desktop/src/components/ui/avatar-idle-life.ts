/**
 * Idle life for agent characters: resting faces take turns waking up for a moment.
 *
 * Every moving face redraws a canvas, and each redraw recomposites the window, so a roster that all
 * moves at once costs a frame loop for as long as the app is open. One shared timer wakes a single
 * on-screen face at a time instead, and nothing is scheduled while the window is hidden or unfocused.
 */

/** Pause between two turns; random within the range so the roster never ticks like a clock. */
const GAP_MS = [3000, 6500] as const

export const IDLE_TURN_MS = 2200

interface IdleFace {
  element: () => Element | null
  wake: () => void
}

const faces = new Set<IdleFace>()
let timer: null | number = null
let last: IdleFace | null = null
let listening = false

const windowInUse = () => document.visibilityState === 'visible' && document.hasFocus()

function onScreen(element: Element | null): boolean {
  if (!element?.isConnected || element.checkVisibility?.({ visibilityProperty: true }) === false) {
    return false
  }

  const { bottom, left, right, top } = element.getBoundingClientRect()

  return bottom > 0 && right > 0 && top < window.innerHeight && left < window.innerWidth
}

function stop() {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
}

function schedule(delay: number) {
  if (timer === null && faces.size > 0 && windowInUse()) {
    timer = window.setTimeout(takeTurn, delay)
  }
}

const gap = () => GAP_MS[0] + Math.random() * (GAP_MS[1] - GAP_MS[0])

function takeTurn() {
  timer = null

  const seen = [...faces].filter(face => onScreen(face.element()))
  // The same face twice in a row reads as a tic; with one face there is no other to pick.
  const others = seen.filter(face => face !== last)
  const pool = others.length ? others : seen
  const next = pool[Math.floor(Math.random() * pool.length)]

  if (next) {
    last = next
    next.wake()
  }

  schedule((next ? IDLE_TURN_MS : 0) + gap())
}

const onWindowUse = () => (windowInUse() ? schedule(gap()) : stop())

function listen(on: boolean) {
  if (on === listening) {
    return
  }

  listening = on
  const change = on ? 'addEventListener' : 'removeEventListener'
  window[change]('focus', onWindowUse)
  window[change]('blur', onWindowUse)
  document[change]('visibilitychange', onWindowUse)
}

/** Put a resting face in the rotation. Returns its way out. */
export function joinIdleLife(face: IdleFace): () => void {
  faces.add(face)
  listen(true)
  schedule(gap())

  return () => {
    faces.delete(face)

    if (last === face) {
      last = null
    }

    if (faces.size === 0) {
      stop()
      listen(false)
    }
  }
}
