import './grokbot-avatar.css'

import { memo, useEffect, useId, useRef } from 'react'

import { cn } from '@/lib/utils'

import {
  computeGrokbotFrameInto,
  createGrokbotPoseFrame,
  eyeShapePath,
  type GrokbotAvatarConfig,
  type GrokbotMood,
  type GrokbotPoseFrame,
  grokbotSeedHash,
  grokbotShapeSpec,
  isNearBlackHex,
  normalizeGrokbotHex
} from './grokbot-avatar-model'

interface AnimatedNode {
  animated: boolean
  bodyGroup: SVGGElement
  bodyPath: SVGPathElement | null
  compact: boolean
  config: GrokbotAvatarConfig
  darkBody: boolean
  glowPath: SVGPathElement | null
  lastBodyD: string
  lastExpr: string
  lastLeftCx: number
  lastLeftCy: number
  lastLeftD: string
  lastLeftRy: number
  lastRightCx: number
  lastRightCy: number
  lastRightD: string
  lastRightRy: number
  lastTransform: string
  leftEye: SVGPathElement | null
  mood: GrokbotMood
  nextPaintAt: number
  originY: number
  phase: number
  pokeAt: number
  rightEye: SVGPathElement | null
  shapePath: string
  svg: SVGSVGElement
}

// ── Shared adaptive procedural SVG animation driver ──────────────────────────────────────────
// One shared rAF clock for every mounted Grokbot avatar (visible-only via IntersectionObserver,
// skips hidden keep-alive tabs and route-covered views, uses fill-rule="evenodd" instead of
// SVG <mask> to avoid offscreen alpha-mask rasterization, zero per-tick object allocations or
// getAttribute DOM reads, automatically paused when hidden / reduced-motion / paused).

const mountedNodes = new Map<SVGSVGElement, AnimatedNode>()
const visibleNodes = new Set<SVGSVGElement>()
const lastPokeBySvg = new WeakMap<SVGSVGElement, number>()
const scratchFrame = createGrokbotPoseFrame()
let io: IntersectionObserver | null = null
let pauseAttrObserver: MutationObserver | null = null
let rafId = 0
let reducedMotionQuery: MediaQueryList | null = null

const WORKING_INTERVAL_MS = 32
const IDLE_LARGE_INTERVAL_MS = 42
const IDLE_COMPACT_INTERVAL_MS = 66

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

function isHiddenByShell(svg: SVGSVGElement): boolean {
  return Boolean(svg.closest('[data-pane-hidden], [data-route-covered]'))
}

function eyesExceedDeadband(node: AnimatedNode, frame: GrokbotPoseFrame, eyeEps: number): boolean {
  return (
    node.lastExpr !== frame.activeExpression ||
    Math.abs(frame.leftEye.cx - node.lastLeftCx) >= eyeEps ||
    Math.abs(frame.leftEye.cy - node.lastLeftCy) >= eyeEps ||
    Math.abs(frame.leftEye.ry - node.lastLeftRy) >= eyeEps ||
    Math.abs(frame.rightEye.cx - node.lastRightCx) >= eyeEps ||
    Math.abs(frame.rightEye.cy - node.lastRightCy) >= eyeEps ||
    Math.abs(frame.rightEye.ry - node.lastRightRy) >= eyeEps
  )
}

function applyNodeEyes(node: AnimatedNode, frame: GrokbotPoseFrame, eyeEps: number, staticPose: boolean): void {
  if (!staticPose && !eyesExceedDeadband(node, frame, eyeEps)) {
    return
  }

  node.lastExpr = frame.activeExpression
  node.lastLeftCx = frame.leftEye.cx
  node.lastLeftCy = frame.leftEye.cy
  node.lastLeftRy = frame.leftEye.ry
  node.lastRightCx = frame.rightEye.cx
  node.lastRightCy = frame.rightEye.cy
  node.lastRightRy = frame.rightEye.ry

  const leftD = eyeShapePath(frame.leftEye, frame.activeExpression, 'left')
  const rightD = eyeShapePath(frame.rightEye, frame.activeExpression, 'right')

  if (node.darkBody) {
    if (node.leftEye && node.lastLeftD !== leftD) {
      node.lastLeftD = leftD
      node.leftEye.setAttribute('d', leftD)
    }

    if (node.rightEye && node.lastRightD !== rightD) {
      node.lastRightD = rightD
      node.rightEye.setAttribute('d', rightD)
    }

    return
  }

  const bodyD = `${node.shapePath} ${leftD} ${rightD}`

  if (node.lastBodyD !== bodyD) {
    node.lastBodyD = bodyD
    node.bodyPath?.setAttribute('d', bodyD)
    node.glowPath?.setAttribute('d', bodyD)
  }
}

function applyNodeTransform(node: AnimatedNode, frame: GrokbotPoseFrame, staticPose: boolean): void {
  const resting =
    staticPose ||
    (Math.abs(frame.dx) < 0.05 &&
      Math.abs(frame.dy) < 0.05 &&
      Math.abs(frame.rollDeg) < 0.08 &&
      Math.abs(frame.scaleX - 1) < 0.002)

  const transform = resting
    ? ''
    : `translate(${frame.dx.toFixed(1)}px, ${frame.dy.toFixed(1)}px) rotate(${frame.rollDeg.toFixed(1)}deg) scale(${frame.scaleX.toFixed(3)}, ${frame.scaleY.toFixed(3)})`

  if (node.lastTransform !== transform) {
    node.lastTransform = transform
    node.bodyGroup.style.transform = transform
  }
}

function paintNode(node: AnimatedNode, nowMs: number, staticPose = false): void {
  const t = staticPose ? 0 : nowMs / 1000
  const pokeElapsed = staticPose || node.pokeAt < 0 ? Infinity : (nowMs - node.pokeAt) / 1000
  const frame = computeGrokbotFrameInto(
    scratchFrame,
    node.config.shape,
    node.config.expression,
    node.mood,
    t,
    staticPose ? 0 : node.phase,
    pokeElapsed
  )

  // Perceptual eye-path deadband: during calm idle breathing between blinks & glances,
  // avoid re-tessellating SVG <path d> for sub-0.1px eye micro-jitter so Blink keeps
  // the animation purely on GPU CSS transform (~0% Skia raster CPU).
  const activePoke = !staticPose && node.pokeAt >= 0 && nowMs - node.pokeAt < 800
  const eyeEps = staticPose ? 0 : node.mood === 'working' || activePoke ? 0.14 : node.compact ? 0.45 : 0.28

  applyNodeEyes(node, frame, eyeEps, staticPose)
  applyNodeTransform(node, frame, staticPose)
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

  const targets = io ? visibleNodes : mountedNodes.keys()
  let activeAnimatedCount = 0

  for (const svg of targets) {
    const node = mountedNodes.get(svg)

    if (!node || !node.animated || !svg.isConnected) {
      continue
    }

    activeAnimatedCount += 1

    if (now < node.nextPaintAt || isHiddenByShell(svg)) {
      continue
    }

    const activePoke = node.pokeAt >= 0 && now - node.pokeAt < 800
    const interval =
      node.mood === 'working' || activePoke
        ? WORKING_INTERVAL_MS
        : node.compact
          ? IDLE_COMPACT_INTERVAL_MS
          : IDLE_LARGE_INTERVAL_MS
    node.nextPaintAt = now + interval
    paintNode(node, now, false)
  }

  if (activeAnimatedCount > 0) {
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
        const node = mountedNodes.get(svg)
        if (node) {
          node.nextPaintAt = 0
        }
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

    if (!pauseAttrObserver && typeof MutationObserver === 'function') {
      pauseAttrObserver = new MutationObserver(() => {
        if (animationsSuppressed()) {
          for (const node of mountedNodes.values()) {
            paintNode(node, performance.now(), true)
          }
        } else {
          for (const node of mountedNodes.values()) {
            node.nextPaintAt = 0
          }
          ensureClock()
        }
      })
      pauseAttrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-renderer-animations-paused', 'data-route-covered']
      })
    }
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

function propsEqual(prev: GrokbotAvatarProps, next: GrokbotAvatarProps): boolean {
  return (
    prev.animated === next.animated &&
    prev.className === next.className &&
    prev.mood === next.mood &&
    prev.pokeToken === next.pokeToken &&
    prev.seed === next.seed &&
    prev.size === next.size &&
    prev.config.shape === next.config.shape &&
    prev.config.expression === next.config.expression &&
    prev.config.color === next.config.color &&
    (prev.config.glow !== false) === (next.config.glow !== false)
  )
}

/** Procedural Grokbot-style animated SVG avatar with transparent sphere-projected cut-out eyes. */
export const GrokbotAvatar = memo(function GrokbotAvatar({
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
  const glowId = `gb-glow-${safeId}`

  const svgRef = useRef<SVGSVGElement | null>(null)
  const bodyGroupRef = useRef<SVGGElement | null>(null)
  const bodyPathRef = useRef<SVGPathElement | null>(null)
  const glowPathRef = useRef<SVGPathElement | null>(null)
  const leftEyeRef = useRef<SVGPathElement | null>(null)
  const rightEyeRef = useRef<SVGPathElement | null>(null)

  const { expression, glow: rawGlow, shape } = config
  const spec = grokbotShapeSpec(shape)
  const color = normalizeGrokbotHex(config.color)
  const darkBody = isNearBlackHex(color)
  const glow = rawGlow !== false
  const compact = size !== undefined && size < 36
  const phase = (grokbotSeedHash((seed || `${shape}:${color}`).toLowerCase()) % 997) / 100

  // Initial deterministic resting frame so first paint is crisp with zero layout flash.
  const initialFrame = computeGrokbotFrameInto(createGrokbotPoseFrame(), shape, expression, mood, 0, 0)
  const initialLeft = eyeShapePath(initialFrame.leftEye, initialFrame.activeExpression, 'left')
  const initialRight = eyeShapePath(initialFrame.rightEye, initialFrame.activeExpression, 'right')
  const initialBodyD = darkBody ? spec.path : `${spec.path} ${initialLeft} ${initialRight}`

  // Register/unregister with IntersectionObserver only on true mount/unmount.
  useEffect(() => {
    const svg = svgRef.current

    if (!svg) {
      return
    }

    return () => {
      mountedNodes.delete(svg)
      visibleNodes.delete(svg)
      io?.unobserve(svg)
    }
  }, [])

  // Update node configuration in place without tearing down IntersectionObserver.
  useEffect(() => {
    const svg = svgRef.current
    const bodyGroup = bodyGroupRef.current

    if (!svg || !bodyGroup) {
      return
    }

    const nodeConfig: GrokbotAvatarConfig = { color, expression, glow, shape }
    const existing = mountedNodes.get(svg)
    const prevPoke = lastPokeBySvg.get(svg) ?? pokeToken
    const poked = pokeToken !== prevPoke
    lastPokeBySvg.set(svg, pokeToken)

    if (!animated) {
      if (existing) {
        mountedNodes.delete(svg)
        visibleNodes.delete(svg)
        io?.unobserve(svg)
      }

      const staticNode: AnimatedNode = {
        animated: false,
        bodyGroup,
        bodyPath: bodyPathRef.current,
        compact,
        config: nodeConfig,
        darkBody,
        glowPath: glowPathRef.current,
        lastBodyD: '',
        lastExpr: '',
        lastLeftCx: Number.NaN,
        lastLeftCy: Number.NaN,
        lastLeftD: '',
        lastLeftRy: Number.NaN,
        lastRightCx: Number.NaN,
        lastRightCy: Number.NaN,
        lastRightD: '',
        lastRightRy: Number.NaN,
        lastTransform: '',
        leftEye: leftEyeRef.current,
        mood,
        nextPaintAt: 0,
        originY: spec.originY,
        phase,
        pokeAt: -1,
        rightEye: rightEyeRef.current,
        shapePath: spec.path,
        svg
      }
      paintNode(staticNode, 0, true)

      return
    }

    ensureObserver()

    const node: AnimatedNode = existing ?? {
      animated: true,
      bodyGroup,
      bodyPath: bodyPathRef.current,
      compact,
      config: nodeConfig,
      darkBody,
      glowPath: glowPathRef.current,
      lastBodyD: initialBodyD,
      lastExpr: '',
      lastLeftCx: Number.NaN,
      lastLeftCy: Number.NaN,
      lastLeftD: initialLeft,
      lastLeftRy: Number.NaN,
      lastRightCx: Number.NaN,
      lastRightCy: Number.NaN,
      lastRightD: initialRight,
      lastRightRy: Number.NaN,
      lastTransform: '',
      leftEye: leftEyeRef.current,
      mood,
      nextPaintAt: 0,
      originY: spec.originY,
      phase,
      pokeAt: -1,
      rightEye: rightEyeRef.current,
      shapePath: spec.path,
      svg
    }

    node.animated = true
    node.bodyGroup = bodyGroup
    node.bodyPath = bodyPathRef.current
    node.compact = compact
    node.config = nodeConfig
    node.darkBody = darkBody
    node.glowPath = glowPathRef.current
    node.lastExpr = ''
    node.leftEye = leftEyeRef.current
    node.mood = mood
    node.nextPaintAt = 0
    node.originY = spec.originY
    node.phase = phase
    node.rightEye = rightEyeRef.current
    node.shapePath = spec.path
    if (poked) {
      node.pokeAt = performance.now()
    }

    if (!existing) {
      mountedNodes.set(svg, node)
      visibleNodes.add(svg)
      io?.observe(svg)
    }

    if (animationsSuppressed()) {
      paintNode(node, performance.now(), true)
    } else {
      ensureClock()
    }
  }, [animated, color, compact, darkBody, expression, glow, initialBodyD, initialLeft, initialRight, mood, phase, pokeToken, shape, spec.originY, spec.path])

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
      {glow ? (
        <defs>
          <radialGradient cx="34%" cy="24%" id={glowId} r="74%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
            <stop offset="56%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.2" />
          </radialGradient>
        </defs>
      ) : null}

      <g ref={bodyGroupRef} style={{ transformOrigin: `32px ${spec.originY}px` }}>
        {darkBody ? (
          <>
            <path d={spec.path} fill={color} />
            {glow ? <path d={spec.path} fill={`url(#${glowId})`} /> : null}
            <path className="grokbot-avatar-dark-rim" d={spec.path} fill="none" strokeWidth="1.2" />
            <path className="grokbot-avatar-dark-eye" d={initialLeft} ref={leftEyeRef} />
            <path className="grokbot-avatar-dark-eye" d={initialRight} ref={rightEyeRef} />
          </>
        ) : (
          <>
            <path d={initialBodyD} fill={color} fillRule="evenodd" ref={bodyPathRef} />
            {glow ? <path d={initialBodyD} fill={`url(#${glowId})`} fillRule="evenodd" ref={glowPathRef} /> : null}
          </>
        )}
      </g>
    </svg>
  )
}, propsEqual)
