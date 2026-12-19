import './grokbot-avatar.css'

import { useEffect, useId, useRef } from 'react'

import { cn } from '@/lib/utils'

import {
  computeGrokbotFrame,
  eyeShapePath,
  type GrokbotAvatarConfig,
  type GrokbotMood,
  grokbotSeedHash,
  grokbotShapeSpec,
  isNearBlackHex,
  normalizeGrokbotHex
} from './grokbot-avatar-model'

interface AnimatedNode {
  bodyGroup: SVGGElement
  config: GrokbotAvatarConfig
  leftEye: SVGPathElement
  mood: GrokbotMood
  originY: number
  phase: number
  pokeAt: number
  rightEye: SVGPathElement
  svg: SVGSVGElement
}

// ── Shared 30fps procedural SVG animation driver ─────────────────────────────────────────────
// One shared rAF clock for every mounted Grokbot avatar (visible-only via IntersectionObserver,
// automatically paused when hidden, reduced-motion, or animations-paused).

const mountedNodes = new Map<SVGSVGElement, AnimatedNode>()
const visibleNodes = new Set<SVGSVGElement>()
const lastPokeBySvg = new WeakMap<SVGSVGElement, number>()
let io: IntersectionObserver | null = null
let rafId = 0
let lastPaint = 0
let reducedMotionQuery: MediaQueryList | null = null

function animationsSuppressed(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return true
  }

  if (document.hidden || document.documentElement.hasAttribute('data-renderer-animations-paused')) {
    return true
  }

  if (!reducedMotionQuery && typeof window.matchMedia === 'function') {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  }

  return Boolean(reducedMotionQuery?.matches)
}

function paintNode(node: AnimatedNode, nowMs: number, staticPose = false): void {
  const t = staticPose ? 0 : nowMs / 1000
  const pokeElapsed = staticPose || node.pokeAt < 0 ? Infinity : (nowMs - node.pokeAt) / 1000
  const frame = computeGrokbotFrame(
    node.config.shape,
    node.config.expression,
    node.mood,
    t,
    staticPose ? 0 : node.phase,
    pokeElapsed
  )

  const leftD = eyeShapePath(frame.leftEye, frame.activeExpression, 'left')
  const rightD = eyeShapePath(frame.rightEye, frame.activeExpression, 'right')

  if (node.leftEye.getAttribute('d') !== leftD) {
    node.leftEye.setAttribute('d', leftD)
  }

  if (node.rightEye.getAttribute('d') !== rightD) {
    node.rightEye.setAttribute('d', rightD)
  }

  const transform =
    staticPose || (Math.abs(frame.dx) < 0.01 && Math.abs(frame.dy) < 0.01 && Math.abs(frame.rollDeg) < 0.05 && Math.abs(frame.scaleX - 1) < 0.002)
      ? ''
      : `translate(${frame.dx.toFixed(2)} ${frame.dy.toFixed(2)}) translate(32 ${node.originY}) rotate(${frame.rollDeg.toFixed(2)}) scale(${frame.scaleX.toFixed(3)} ${frame.scaleY.toFixed(3)}) translate(-32 ${-node.originY})`

  if (node.bodyGroup.getAttribute('transform') !== transform) {
    if (transform) {
      node.bodyGroup.setAttribute('transform', transform)
    } else {
      node.bodyGroup.removeAttribute('transform')
    }
  }
}

function tickClock(now: number): void {
  rafId = 0

  if (mountedNodes.size === 0) {
    return
  }

  if (animationsSuppressed()) {
    // Keep resting pose cleanly painted and stop ticking until visibility/motion changes.
    for (const node of mountedNodes.values()) {
      paintNode(node, now, true)
    }

    return
  }

  // Cap at ~30fps for smooth procedural character animation with minimal CPU overhead.
  if (now - lastPaint >= 32) {
    lastPaint = now
    const targets = io ? visibleNodes : mountedNodes.keys()

    for (const svg of targets) {
      const node = mountedNodes.get(svg)

      if (node && svg.isConnected) {
        paintNode(node, now, false)
      }
    }
  }

  if (!io || visibleNodes.size > 0) {
    rafId = window.requestAnimationFrame(tickClock)
  }
}

function ensureClock(): void {
  if (typeof window === 'undefined' || rafId || mountedNodes.size === 0 || animationsSuppressed()) {
    return
  }

  if (!io || visibleNodes.size > 0) {
    rafId = window.requestAnimationFrame(tickClock)
  }
}

function ensureObserver(): void {
  if (io || typeof IntersectionObserver !== 'function') {
    return
  }

  io = new IntersectionObserver(entries => {
    let becameVisible = false

    for (const entry of entries) {
      const svg = entry.target as SVGSVGElement

      if (entry.isIntersecting) {
        visibleNodes.add(svg)
        becameVisible = true
      } else {
        visibleNodes.delete(svg)
      }
    }

    if (becameVisible) {
      ensureClock()
    }
  })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        ensureClock()
      }
    })
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionQuery.addEventListener?.('change', () => {
      if (reducedMotionQuery?.matches) {
        for (const node of mountedNodes.values()) {
          paintNode(node, performance.now(), true)
        }
      } else {
        ensureClock()
      }
    })
  }
}

export interface GrokbotAvatarProps {
  config: GrokbotAvatarConfig
  /** Optional profile/seed string so sibling avatars blink & glance on independent rhythms. */
  seed?: null | string
  /** Idle breathing/glances vs energetic working/thinking choreography. */
  mood?: GrokbotMood
  /** Disable animation (e.g. static shape selector tiles). */
  animated?: boolean
  /** Edge size in px; omit to let CSS size the SVG. */
  size?: number
  className?: string
  /** Incremented by parent (or click in Studio) to trigger a joyful poke bounce. */
  pokeToken?: number
}

/** Procedural Grokbot-style animated SVG avatar with transparent sphere-projected cut-out eyes. */
export function GrokbotAvatar({
  animated = true,
  className,
  config,
  mood = 'idle',
  pokeToken = 0,
  seed,
  size
}: GrokbotAvatarProps) {
  const rawId = useId()
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  const maskId = `gb-mask-${safeId}`
  const glowId = `gb-glow-${safeId}`

  const svgRef = useRef<SVGSVGElement | null>(null)
  const bodyGroupRef = useRef<SVGGElement | null>(null)
  const leftEyeRef = useRef<SVGPathElement | null>(null)
  const rightEyeRef = useRef<SVGPathElement | null>(null)

  const { expression, glow: rawGlow, shape } = config
  const spec = grokbotShapeSpec(shape)
  const color = normalizeGrokbotHex(config.color)
  const darkBody = isNearBlackHex(color)
  const glow = rawGlow !== false
  const phase = (grokbotSeedHash((seed || `${shape}:${color}`).toLowerCase()) % 997) / 100

  // Initial deterministic resting frame so first paint is crisp with zero layout flash.
  const initialFrame = computeGrokbotFrame(shape, expression, mood, 0, 0)
  const initialLeft = eyeShapePath(initialFrame.leftEye, initialFrame.activeExpression, 'left')
  const initialRight = eyeShapePath(initialFrame.rightEye, initialFrame.activeExpression, 'right')

  useEffect(() => {
    const svg = svgRef.current
    const bodyGroup = bodyGroupRef.current
    const leftEye = leftEyeRef.current
    const rightEye = rightEyeRef.current

    if (!svg || !bodyGroup || !leftEye || !rightEye) {
      return
    }

    const nodeConfig: GrokbotAvatarConfig = { color, expression, glow, shape }

    if (!animated) {
      const staticNode: AnimatedNode = {
        bodyGroup,
        config: nodeConfig,
        leftEye,
        mood,
        originY: spec.originY,
        phase,
        pokeAt: -1,
        rightEye,
        svg
      }
      paintNode(staticNode, 0, true)

      return
    }

    ensureObserver()
    const existing = mountedNodes.get(svg)
    const prevPoke = lastPokeBySvg.get(svg) ?? pokeToken
    const poked = pokeToken !== prevPoke
    lastPokeBySvg.set(svg, pokeToken)

    const node: AnimatedNode = {
      bodyGroup,
      config: nodeConfig,
      leftEye,
      mood,
      originY: spec.originY,
      phase,
      pokeAt: poked ? performance.now() : (existing?.pokeAt ?? -1),
      rightEye,
      svg
    }

    mountedNodes.set(svg, node)
    visibleNodes.add(svg)
    io?.observe(svg)

    if (animationsSuppressed()) {
      paintNode(node, performance.now(), true)
    } else {
      ensureClock()
    }

    return () => {
      // Unregister only on unmount; prop updates re-insert synchronously in the next effect.
      mountedNodes.delete(svg)
      visibleNodes.delete(svg)
      io?.unobserve(svg)
    }
  }, [animated, color, expression, glow, mood, phase, pokeToken, shape, spec.originY])

  return (
    <svg
      aria-hidden
      className={cn('grokbot-avatar', className)}
      data-grokbot-expression={config.expression}
      data-grokbot-mood={mood}
      data-grokbot-shape={config.shape}
      data-slot="grokbot-avatar"
      height={size}
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
    >
      <defs>
        {!darkBody ? (
          <mask id={maskId}>
            <rect fill="#ffffff" height="64" width="64" x="0" y="0" />
            <path d={initialLeft} fill="#000000" ref={leftEyeRef} />
            <path d={initialRight} fill="#000000" ref={rightEyeRef} />
          </mask>
        ) : null}
        {glow ? (
          <radialGradient cx="34%" cy="24%" id={glowId} r="74%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
            <stop offset="56%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.2" />
          </radialGradient>
        ) : null}
      </defs>

      <g ref={bodyGroupRef}>
        {darkBody ? (
          <>
            <path d={spec.path} fill={color} />
            {glow ? <path d={spec.path} fill={`url(#${glowId})`} /> : null}
            <path className="grokbot-avatar-dark-rim" d={spec.path} fill="none" strokeWidth="1.2" />
            <path className="grokbot-avatar-dark-eye" d={initialLeft} ref={leftEyeRef} />
            <path className="grokbot-avatar-dark-eye" d={initialRight} ref={rightEyeRef} />
          </>
        ) : (
          <g mask={`url(#${maskId})`}>
            <path d={spec.path} fill={color} />
            {glow ? <path d={spec.path} fill={`url(#${glowId})`} /> : null}
          </g>
        )}
      </g>
    </svg>
  )
}
