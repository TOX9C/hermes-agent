/**
 * Procedural Grokbot-style animated avatar model:
 * 12 soft silhouettes, 8 expressive cut-out eye moods, 12 vibrant colors,
 * pseudo-3D spherical eye projection (yaw/pitch/roll), organic blinks & glances,
 * working-state choreography, and standalone SVG/PNG export.
 */

export type GrokbotBodyShape =
  | 'drop'
  | 'squircle'
  | 'cloud'
  | 'circle'
  | 'hexagon'
  | 'clover'
  | 'dome'
  | 'spark'
  | 'cat'
  | 'bean'
  | 'diamond'
  | 'ghost'

export type GrokbotExpression =
  | 'calm'
  | 'happy'
  | 'curious'
  | 'playful'
  | 'focused'
  | 'sleepy'
  | 'surprised'
  | 'cute'

export type GrokbotMood = 'idle' | 'working'

export interface GrokbotAvatarConfig {
  shape: GrokbotBodyShape
  expression: GrokbotExpression
  color: string
  glow?: boolean
}

export interface GrokbotShapeSpec {
  id: GrokbotBodyShape
  label: string
  /** Smooth silhouette SVG path inside a 0..64 × 0..64 viewBox. */
  path: string
  /** Resting vertical eye center in the 64×64 box. */
  eyeY: number
  /** Resting half-separation between left and right eyes (degrees on virtual sphere). */
  eyeAzimuthDeg: number
  /** Eye scale multiplier for silhouette proportions. */
  eyeScale: number
  /** Transform origin for squash/stretch & tilt. */
  originY: number
}

export interface GrokbotExpressionSpec {
  id: GrokbotExpression
  label: string
}

export interface GrokbotColorSpec {
  id: string
  label: string
  hex: string
}

export const GROKBOT_SHAPES: readonly GrokbotShapeSpec[] = [
  {
    id: 'drop',
    label: 'Drop',
    path: 'M32 6 C37 6 55 24 55 39 C55 51.5 44.8 58 32 58 C19.2 58 9 51.5 9 39 C9 24 27 6 32 6 Z',
    eyeY: 37.5,
    eyeAzimuthDeg: 18,
    eyeScale: 1,
    originY: 42
  },
  {
    id: 'squircle',
    label: 'Squircle',
    path: 'M32 8 C49 8 56 15 56 32 C56 49 49 56 32 56 C15 56 8 49 8 32 C8 15 15 8 32 8 Z',
    eyeY: 33,
    eyeAzimuthDeg: 19,
    eyeScale: 1.04,
    originY: 36
  },
  {
    id: 'cloud',
    label: 'Cloud',
    path: 'M18 52 C10.5 52 6 46.8 6 40.2 C6 34.4 9.8 29.8 14.8 28.6 C14.5 18.8 21.8 12 31.2 12 C38.8 12 45 16.4 47.4 23 C53.8 24.4 58 29.8 58 36.4 C58 45.2 51.6 52 43 52 Z',
    eyeY: 36.5,
    eyeAzimuthDeg: 19,
    eyeScale: 0.94,
    originY: 38
  },
  {
    id: 'circle',
    label: 'Orb',
    path: 'M32 7 A25 25 0 1 1 31.99 7 Z',
    eyeY: 32,
    eyeAzimuthDeg: 19.5,
    eyeScale: 1.04,
    originY: 34
  },
  {
    id: 'hexagon',
    label: 'Hex',
    path: 'M27.6 8.2 Q32 5.6 36.4 8.2 L51.6 17 Q56 19.6 56 24.6 L56 39.4 Q56 44.4 51.6 47 L36.4 55.8 Q32 58.4 27.6 55.8 L12.4 47 Q8 44.4 8 39.4 L8 24.6 Q8 19.6 12.4 17 Z',
    eyeY: 32.5,
    eyeAzimuthDeg: 18.5,
    eyeScale: 1,
    originY: 35
  },
  {
    id: 'clover',
    label: 'Clover',
    path: 'M32 10 C39.5 6 49 10.5 49 19 C56.5 22 58 32 52 38.5 C56.5 46 50.5 55.5 42 53.5 C37 59.5 27 59.5 22 53.5 C13.5 55.5 7.5 46 12 38.5 C6 32 7.5 22 15 19 C15 10.5 24.5 6 32 10 Z',
    eyeY: 33.5,
    eyeAzimuthDeg: 17.5,
    eyeScale: 0.96,
    originY: 36
  },
  {
    id: 'dome',
    label: 'Dome',
    path: 'M32 8 C47.5 8 56 19 56 33 C56 36.8 53.4 39.4 49.4 39.4 L45.2 39.4 L45.2 48.8 C45.2 53.4 41.6 56 36.8 56 L27.2 56 C22.4 56 18.8 53.4 18.8 48.8 L18.8 39.4 L14.6 39.4 C10.6 39.4 8 36.8 8 33 C8 19 16.5 8 32 8 Z',
    eyeY: 30,
    eyeAzimuthDeg: 17.5,
    eyeScale: 0.96,
    originY: 38
  },
  {
    id: 'spark',
    label: 'Sun',
    path: 'M32 6 C35 6 36.4 10.4 39.2 11.4 C42 12.4 45.6 9.4 48 11.4 C50.4 13.4 48.6 17.8 50.4 20.2 C52.2 22.6 56.8 22.4 57.6 25.4 C58.4 28.4 54.4 31 54.4 34 C54.4 37 58.2 39.8 57.2 42.6 C56.2 45.4 51.6 45 49.6 47.2 C47.6 49.4 49.2 53.8 46.6 55.6 C44 57.4 40.6 54.2 37.8 55 C35 55.8 33.8 59.6 30.8 59.4 C27.8 59.2 26.8 55.2 24 54.4 C21.2 53.6 17.6 56.6 15.2 54.6 C12.8 52.6 14.6 48.2 12.8 45.8 C11 43.4 6.4 43.4 5.8 40.4 C5.2 37.4 9.2 34.8 9.2 31.8 C9.2 28.8 5.6 26 6.6 23.2 C7.6 20.4 12.2 20.8 14.2 18.6 C16.2 16.4 14.8 12 17.4 10.2 C20 8.4 23.2 11.6 26 10.8 C28.8 10 29 6 32 6 Z',
    eyeY: 33,
    eyeAzimuthDeg: 17,
    eyeScale: 0.94,
    originY: 34
  },
  {
    id: 'cat',
    label: 'Cat',
    path: 'M14 10 C17 9 22 14.5 25.5 17 C29.8 16 34.2 16 38.5 17 C42 14.5 47 9 50 10 C53 11 53.2 19.5 52.5 24.5 C55.2 28.8 56.5 34 56 39.5 C55 50.2 45.4 56.5 32 56.5 C18.6 56.5 9 50.2 8 39.5 C7.5 34 8.8 28.8 11.5 24.5 C10.8 19.5 11 11 14 10 Z',
    eyeY: 36,
    eyeAzimuthDeg: 18.5,
    eyeScale: 0.98,
    originY: 40
  },
  {
    id: 'bean',
    label: 'Pebble',
    path: 'M24 10 C38 7.5 55.5 16 56 31.5 C56.5 47 44.5 56 29.5 56 C14.5 56 7 47.5 7.5 33.5 C8 19.5 13 12 24 10 Z',
    eyeY: 33,
    eyeAzimuthDeg: 18.5,
    eyeScale: 1,
    originY: 36
  },
  {
    id: 'diamond',
    label: 'Gem',
    path: 'M27.4 8.8 Q32 4.2 36.6 8.8 L55.2 27.4 Q59.8 32 55.2 36.6 L36.6 55.2 Q32 59.8 27.4 55.2 L8.8 36.6 Q4.2 32 8.8 27.4 Z',
    eyeY: 32.5,
    eyeAzimuthDeg: 17,
    eyeScale: 0.96,
    originY: 34
  },
  {
    id: 'ghost',
    label: 'Spirit',
    path: 'M32 7 C46.4 7 55 17.2 55 31.5 L55 49.5 C55 54 50.4 56.2 47.2 53.4 C44.8 51.3 41.2 51.3 38.8 53.6 C35.2 57 28.8 57 25.2 53.6 C22.8 51.3 19.2 51.3 16.8 53.4 C13.6 56.2 9 54 9 49.5 L9 31.5 C9 17.2 17.6 7 32 7 Z',
    eyeY: 30,
    eyeAzimuthDeg: 18.5,
    eyeScale: 1,
    originY: 36
  }
]

export const GROKBOT_EXPRESSIONS: readonly GrokbotExpressionSpec[] = [
  { id: 'calm', label: 'Calm' },
  { id: 'happy', label: 'Happy' },
  { id: 'curious', label: 'Curious' },
  { id: 'playful', label: 'Playful' },
  { id: 'focused', label: 'Focused' },
  { id: 'sleepy', label: 'Sleepy' },
  { id: 'surprised', label: 'Wide' },
  { id: 'cute', label: 'Cute' }
]

export const GROKBOT_COLORS: readonly GrokbotColorSpec[] = [
  { id: 'tangerine', label: 'Tangerine', hex: '#ff6700' },
  { id: 'electric', label: 'Electric Blue', hex: '#1b8dff' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'emerald', label: 'Emerald', hex: '#09c97b' },
  { id: 'coral', label: 'Coral Red', hex: '#ef4444' },
  { id: 'rose', label: 'Rose Pink', hex: '#f43f8e' },
  { id: 'amber', label: 'Sunny Amber', hex: '#f5b700' },
  { id: 'cyan', label: 'Sky Cyan', hex: '#06b6d4' },
  { id: 'indigo', label: 'Indigo', hex: '#6366f1' },
  { id: 'teal', label: 'Mint Teal', hex: '#14b8a6' },
  { id: 'lime', label: 'Lime', hex: '#84cc16' },
  { id: 'obsidian', label: 'Obsidian', hex: '#18181c' }
]

const SHAPE_BY_ID = new Map<string, GrokbotShapeSpec>(GROKBOT_SHAPES.map(spec => [spec.id, spec]))
const EXPRESSION_SET = new Set<string>(GROKBOT_EXPRESSIONS.map(spec => spec.id))
const HEX_6_RE = /^#?([0-9a-f]{6})$/i
const GROKBOT_TOKEN_RE = /^grokbot:([a-z]+):([a-z]+):([0-9a-f]{6})(:flat)?$/i

export function isGrokbotShape(value: null | string | undefined): value is GrokbotBodyShape {
  return typeof value === 'string' && SHAPE_BY_ID.has(value)
}

export function isGrokbotExpression(value: null | string | undefined): value is GrokbotExpression {
  return typeof value === 'string' && EXPRESSION_SET.has(value)
}

export function normalizeGrokbotHex(value: null | string | undefined, fallback = '#1b8dff'): string {
  if (!value) {
    return fallback
  }

  const match = HEX_6_RE.exec(value.trim())

  return match ? `#${match[1]!.toLowerCase()}` : fallback
}

export function grokbotShapeSpec(shape: GrokbotBodyShape): GrokbotShapeSpec {
  return SHAPE_BY_ID.get(shape) ?? GROKBOT_SHAPES[0]!
}

/** Encode a Grokbot avatar selection for `BotMeta.shape` cross-machine sync. */
export function formatGrokbotShape(config: GrokbotAvatarConfig): string {
  const shape = isGrokbotShape(config.shape) ? config.shape : 'squircle'
  const expression = isGrokbotExpression(config.expression) ? config.expression : 'calm'
  const hex = normalizeGrokbotHex(config.color).slice(1)
  const suffix = config.glow === false ? ':flat' : ''

  return `grokbot:${shape}:${expression}:${hex}${suffix}`
}

/** Parse a synced `BotMeta.shape` token (`grokbot:drop:calm:ef4444[:flat]`). */
export function parseGrokbotShape(token: null | string | undefined): GrokbotAvatarConfig | null {
  if (!token) {
    return null
  }

  const match = GROKBOT_TOKEN_RE.exec(token.trim())

  if (!match) {
    return null
  }

  const shape = match[1]!.toLowerCase()
  const expression = match[2]!.toLowerCase()

  if (!isGrokbotShape(shape) || !isGrokbotExpression(expression)) {
    return null
  }

  return {
    shape,
    expression,
    color: `#${match[3]!.toLowerCase()}`,
    glow: !match[4]
  }
}

/** Deterministic FNV-1a hash used for per-agent presets and organic phase offsets. */
export function grokbotSeedHash(seed: string): number {
  let hash = 2166136261

  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

/** Curated charming defaults for well-known profile names, deterministic hash for any other name. */
const NAMED_PRESETS: Record<string, GrokbotAvatarConfig> = {
  yolk: { shape: 'drop', expression: 'calm', color: '#ef4444', glow: true },
  'dr-eggbot-v2': { shape: 'drop', expression: 'calm', color: '#ef4444', glow: true },
  poteto: { shape: 'cloud', expression: 'happy', color: '#ff6700', glow: true },
  default: { shape: 'squircle', expression: 'calm', color: '#1b8dff', glow: true },
  hermes: { shape: 'squircle', expression: 'calm', color: '#1b8dff', glow: true },
  mochi: { shape: 'clover', expression: 'cute', color: '#8b5cf6', glow: true },
  hoot: { shape: 'cat', expression: 'curious', color: '#6366f1', glow: true },
  dusty: { shape: 'ghost', expression: 'playful', color: '#06b6d4', glow: true },
  research: { shape: 'hexagon', expression: 'curious', color: '#09c97b', glow: true },
  review: { shape: 'diamond', expression: 'focused', color: '#f5b700', glow: true }
}

export function defaultGrokbotFor(profile: null | string | undefined): GrokbotAvatarConfig {
  const key = (profile ?? '').trim().toLowerCase()

  if (key && NAMED_PRESETS[key]) {
    return { ...NAMED_PRESETS[key]! }
  }

  const h = grokbotSeedHash(key || 'agent')
  const shape = GROKBOT_SHAPES[h % GROKBOT_SHAPES.length]!.id
  const expression = GROKBOT_EXPRESSIONS[(h >>> 4) % GROKBOT_EXPRESSIONS.length]!.id
  // Keep Obsidian opt-in rather than default-hashed so auto-assigned rosters feel colorful.
  const colorPool = GROKBOT_COLORS.slice(0, GROKBOT_COLORS.length - 1)
  const color = colorPool[(h >>> 8) % colorPool.length]!.hex

  return { shape, expression, color, glow: true }
}

export function isNearBlackHex(hex: string): boolean {
  const clean = normalizeGrokbotHex(hex, '#1b8dff').slice(1)
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)

  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 46
}

export function randomGrokbotConfig(previous?: GrokbotAvatarConfig | null): GrokbotAvatarConfig {
  const pick = <T,>(arr: readonly T[], exclude?: T): T => {
    const filtered = exclude !== undefined && arr.length > 1 ? arr.filter(item => item !== exclude) : arr

    return filtered[Math.floor(Math.random() * filtered.length)]!
  }

  return {
    shape: pick(GROKBOT_SHAPES, previous ? grokbotShapeSpec(previous.shape) : undefined).id,
    expression: pick(GROKBOT_EXPRESSIONS).id,
    color: pick(GROKBOT_COLORS, previous ? GROKBOT_COLORS.find(c => c.hex === previous.color) : undefined).hex,
    glow: previous?.glow ?? true
  }
}

// ── Procedural Sphere-Projected Animation Math ────────────────────────────────────────────────

export interface ProjectedEye {
  cx: number
  cy: number
  rx: number
  ry: number
  tiltDeg: number
  openness: number
  visible: boolean
}

export interface GrokbotPoseFrame {
  /** Whole body translation in 64×64 SVG units. */
  dx: number
  dy: number
  /** Whole body squash & stretch around origin. */
  scaleX: number
  scaleY: number
  /** Whole body roll in degrees. */
  rollDeg: number
  /** Head yaw & pitch in degrees (drives virtual-sphere eye projection). */
  yawDeg: number
  pitchDeg: number
  leftEye: ProjectedEye
  rightEye: ProjectedEye
  /** Effective expression for this frame (poke briefly turns into 'happy'). */
  activeExpression: GrokbotExpression
}

const DEG = Math.PI / 180

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))

  return t * t * (3 - 2 * t)
}

/** Smooth natural blink envelope: 1 = open, 0.08 = shut. */
function blinkEnvelope(cycleT: number, duration = 0.24): number {
  if (cycleT < 0 || cycleT > duration) {
    return 1
  }

  const p = cycleT / duration
  // Fast close (first 42%), slightly softer open (remaining 58%) — matches Grokbot anatomy!
  const shut = p < 0.42 ? smoothstep(0, 0.42, p) : 1 - smoothstep(0.42, 1, p)

  return 1 - 0.92 * shut
}

/** Project one eye from virtual sphere coordinates (azimuth, elevation) rotated by (yaw, pitch) into `out`. */
function projectSphereEyeInto(
  out: ProjectedEye,
  azimuthDeg: number,
  elevationDeg: number,
  yawDeg: number,
  pitchDeg: number,
  spec: GrokbotShapeSpec,
  baseRx: number,
  baseRy: number,
  openness: number
): ProjectedEye {
  const sphereR = 23.5
  const az = azimuthDeg * DEG
  const el = elevationDeg * DEG

  // Start point on unit sphere facing +Z
  const cosEl = Math.cos(el)
  const x0 = cosEl * Math.sin(az)
  const y0 = Math.sin(el)
  const z0 = cosEl * Math.cos(az)

  // Rotate around X (pitch) then Y (yaw)
  const pRad = pitchDeg * DEG
  const cosP = Math.cos(pRad)
  const sinP = Math.sin(pRad)
  const y1 = y0 * cosP - z0 * sinP
  const z1 = y0 * sinP + z0 * cosP

  const yRad = yawDeg * DEG
  const cosY = Math.cos(yRad)
  const sinY = Math.sin(yRad)
  const x2 = x0 * cosY + z1 * sinY
  const z2 = -x0 * sinY + z1 * cosY

  // Orthographic foreshortening: eyes narrow smoothly as they curve toward the silhouette edge
  const foreshortenX = Math.max(0.42, Math.sqrt(Math.max(0, 1 - x2 * x2 * 0.72)))
  const foreshortenY = Math.max(0.55, Math.sqrt(Math.max(0, 1 - y1 * y1 * 0.45)))

  out.cx = 32 + x2 * sphereR
  out.cy = spec.eyeY + y1 * sphereR * 0.78
  out.rx = baseRx * spec.eyeScale * foreshortenX
  out.ry = Math.max(0.9, baseRy * spec.eyeScale * foreshortenY * openness)
  out.tiltDeg = -x2 * y1 * 18
  out.openness = openness
  out.visible = z2 > 0.08

  return out
}

/** Create a reusable pose frame buffer for zero-allocation animation ticks. */
export function createGrokbotPoseFrame(): GrokbotPoseFrame {
  return {
    dx: 0,
    dy: 0,
    scaleX: 1,
    scaleY: 1,
    rollDeg: 0,
    yawDeg: 0,
    pitchDeg: 0,
    leftEye: { cx: 0, cy: 0, rx: 0, ry: 0, tiltDeg: 0, openness: 1, visible: true },
    rightEye: { cx: 0, cy: 0, rx: 0, ry: 0, tiltDeg: 0, openness: 1, visible: true },
    activeExpression: 'calm'
  }
}

const EXPRESSION_EYE_METRICS: Readonly<
  Partial<Record<GrokbotExpression, readonly [baseRx: number, baseRy: number, leftMult: number, rightMult: number]>>
> = {
  cute: [3.45, 3.85, 1, 1],
  surprised: [3.5, 7.2, 1, 1],
  curious: [3.1, 5.9, 0.88, 1.12],
  sleepy: [3.55, 3.2, 1, 1],
  focused: [3.25, 5.3, 1, 1],
  happy: [3.8, 4.1, 1, 1]
}
const DEFAULT_EYE_METRICS = [3.05, 6.1, 1, 1] as const

/** Compute one full animation frame into `out` (zero object allocations per tick). */
export function computeGrokbotFrameInto(
  out: GrokbotPoseFrame,
  shape: GrokbotBodyShape,
  expression: GrokbotExpression,
  mood: GrokbotMood,
  t: number,
  phase = 0,
  pokeElapsed = Infinity
): GrokbotPoseFrame {
  const spec = grokbotShapeSpec(shape)
  const time = t + phase

  let yawDeg = 0
  let pitchDeg = 0
  let rollDeg = 0
  let dx = 0
  let dy = 0
  let scaleX = 1
  let scaleY = 1
  let leftOpen = 1
  let rightOpen = 1
  let activeExpression = expression

  if (mood === 'working') {
    // Active thinking / inspecting choreography: lively scan glances, rhythmic squash-stretch, tilt.
    const scanCycle = Math.sin(time * 2.15)
    yawDeg = scanCycle * 22 + Math.sin(time * 0.9) * 6
    pitchDeg = -4.5 + Math.sin(time * 1.65) * 8
    rollDeg = Math.sin(time * 2.15 - 0.35) * 6.5
    const bounce = Math.sin(time * 4.3)
    dy = -Math.abs(bounce) * 1.9
    scaleX = 1 + bounce * 0.045
    scaleY = 1 - bounce * 0.045
    dx = scanCycle * 0.9

    const blink = blinkEnvelope(time % 2.4, 0.22)
    leftOpen = blink
    rightOpen = blink
  } else {
    // Organic idle choreography: calm breathing + smooth intermittent glances + natural blinks.
    const breath = Math.sin(time * 1.75)
    dy = breath * 0.65
    scaleX = 1 + breath * 0.014
    scaleY = 1 - breath * 0.014

    // Intermittent glance window inside an 8.5s phrase so the bot rests centered, then looks around!
    const phrase = time % 8.5
    let glanceTargetYaw = 0
    let glanceTargetPitch = 0
    if (phrase > 1.8 && phrase < 3.6) {
      const env = Math.sin(((phrase - 1.8) / 1.8) * Math.PI)
      const dir = Math.sin(Math.floor(time / 8.5) * 2.7 + phase) >= 0 ? 1 : -1
      glanceTargetYaw = dir * 21 * env
      glanceTargetPitch = -5.5 * env
    } else if (phrase > 5.4 && phrase < 6.9) {
      const env = Math.sin(((phrase - 5.4) / 1.5) * Math.PI)
      const dir = Math.cos(Math.floor(time / 8.5) * 1.9 + phase) >= 0 ? 1 : -1
      glanceTargetYaw = -dir * 16 * env
      glanceTargetPitch = 4.5 * env
    }

    yawDeg = glanceTargetYaw + Math.sin(time * 0.72) * 2.5
    pitchDeg = glanceTargetPitch + Math.sin(time * 0.55) * 1.8
    rollDeg = yawDeg * 0.16 + Math.sin(time * 0.85) * 1.4

    // Natural single blink every ~3.8s + occasional double blink
    const b1 = blinkEnvelope(time % 3.8, 0.24)
    const b2 = blinkEnvelope((time + 0.34) % 11.4, 0.22)
    const blink = Math.min(b1, b2)
    leftOpen = blink
    rightOpen = blink

    // Expression-specific ambient personality nuances
    if (expression === 'playful') {
      const winkWindow = time % 4.6
      if (winkWindow > 2.2 && winkWindow < 2.95) {
        rightOpen = Math.min(rightOpen, blinkEnvelope(winkWindow - 2.2, 0.75))
        rollDeg += 5 * Math.sin(((winkWindow - 2.2) / 0.75) * Math.PI)
      }
    } else if (expression === 'curious') {
      rollDeg += 6 * Math.sin(time * 1.05)
      yawDeg += Math.sin(time * 1.2) * 8
    } else if (expression === 'sleepy') {
      yawDeg *= 0.45
      pitchDeg = 4 + Math.sin(time * 0.6) * 2
      dy = Math.sin(time * 1.1) * 1.1
    } else if (expression === 'happy') {
      dy = -Math.abs(Math.sin(time * 2.4)) * 1.1
    }
  }

  // Interactive poke reaction (Studio click): elastic squash-jump + happy expression!
  if (pokeElapsed >= 0 && pokeElapsed < 0.75) {
    const p = pokeElapsed / 0.75
    const spring = Math.exp(-5.5 * p) * Math.sin(p * Math.PI * 3)
    scaleX += spring * 0.18
    scaleY -= spring * 0.16
    dy -= Math.sin(p * Math.PI) * 4.2
    rollDeg += spring * 12
    activeExpression = 'happy'
  }

  const [baseRx, baseRy, leftScaleMult, rightScaleMult] =
    EXPRESSION_EYE_METRICS[activeExpression] ?? DEFAULT_EYE_METRICS

  projectSphereEyeInto(
    out.leftEye,
    -spec.eyeAzimuthDeg,
    0,
    yawDeg,
    pitchDeg,
    spec,
    baseRx * leftScaleMult,
    baseRy * leftScaleMult,
    leftOpen
  )
  projectSphereEyeInto(
    out.rightEye,
    spec.eyeAzimuthDeg,
    0,
    yawDeg,
    pitchDeg,
    spec,
    baseRx * rightScaleMult,
    baseRy * rightScaleMult,
    rightOpen
  )

  out.dx = dx
  out.dy = dy
  out.scaleX = scaleX
  out.scaleY = scaleY
  out.rollDeg = rollDeg
  out.yawDeg = yawDeg
  out.pitchDeg = pitchDeg
  out.activeExpression = activeExpression

  return out
}

/** Compute one full animation frame for a Grokbot avatar at time `t` (seconds). */
export function computeGrokbotFrame(
  shape: GrokbotBodyShape,
  expression: GrokbotExpression,
  mood: GrokbotMood,
  t: number,
  phase = 0,
  pokeElapsed = Infinity
): GrokbotPoseFrame {
  return computeGrokbotFrameInto(createGrokbotPoseFrame(), shape, expression, mood, t, phase, pokeElapsed)
}

/** Build the SVG path string for one eye given its projected ellipse & active expression. */
export function eyeShapePath(eye: ProjectedEye, expression: GrokbotExpression, side: 'left' | 'right'): string {
  const { cx, cy, openness, rx, ry } = eye

  if (!eye.visible) {
    return ''
  }

  // Closed blink state -> crisp rounded horizontal pill
  if (openness < 0.22) {
    const w = rx * 1.18
    const h = Math.max(1.05, rx * 0.34)

    return roundedRectPath(cx - w, cy - h, w * 2, h * 2, h)
  }

  if (expression === 'happy') {
    // Joyful upward crescent/arch cutout (`^ ^`)
    const w = rx * 1.15
    const h = Math.max(1.6, ry * 0.72)
    const archY = cy + h * 0.45

    return `M ${(cx - w).toFixed(1)} ${archY.toFixed(1)} Q ${cx.toFixed(1)} ${(cy - h * 1.25).toFixed(1)} ${(cx + w).toFixed(1)} ${archY.toFixed(1)} Q ${cx.toFixed(1)} ${(cy - h * 0.18).toFixed(1)} ${(cx - w).toFixed(1)} ${archY.toFixed(1)} Z`
  }

  if (expression === 'sleepy') {
    // Cozy flat-top half-moon cutout
    const w = rx * 1.06
    const topY = cy - ry * 0.25
    const botY = cy + ry * 1.05

    return `M ${(cx - w).toFixed(1)} ${topY.toFixed(1)} L ${(cx + w).toFixed(1)} ${topY.toFixed(1)} C ${(cx + w).toFixed(1)} ${botY.toFixed(1)} ${(cx - w).toFixed(1)} ${botY.toFixed(1)} ${(cx - w).toFixed(1)} ${topY.toFixed(1)} Z`
  }

  if (expression === 'focused') {
    // Confident slight inward brow slant at the top of the capsule
    const x1 = cx - rx
    const x2 = cx + rx
    const topBase = cy - ry
    const bot = cy + ry
    const slant = Math.min(ry * 0.48, 2.3)
    const tl = side === 'left' ? topBase : topBase + slant
    const tr = side === 'left' ? topBase + slant : topBase
    const r = Math.min(rx, ry * 0.65)

    return `M ${x1.toFixed(1)} ${(tl + r * 0.5).toFixed(1)} Q ${x1.toFixed(1)} ${tl.toFixed(1)} ${(x1 + r * 0.6).toFixed(1)} ${tl.toFixed(1)} L ${(x2 - r * 0.6).toFixed(1)} ${tr.toFixed(1)} Q ${x2.toFixed(1)} ${tr.toFixed(1)} ${x2.toFixed(1)} ${(tr + r * 0.5).toFixed(1)} L ${x2.toFixed(1)} ${(bot - r).toFixed(1)} Q ${x2.toFixed(1)} ${bot.toFixed(1)} ${(x2 - r).toFixed(1)} ${bot.toFixed(1)} L ${(x1 + r).toFixed(1)} ${bot.toFixed(1)} Q ${x1.toFixed(1)} ${bot.toFixed(1)} ${x1.toFixed(1)} ${(bot - r).toFixed(1)} Z`
  }

  // Iconic Grokbot rounded capsule pill (or cute round dot when rx ≈ ry)
  return roundedRectPath(cx - rx, cy - ry, rx * 2, ry * 2, Math.min(rx, ry))
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const cr = Math.min(r, w / 2, h / 2)
  const x2 = x + w
  const y2 = y + h
  const c = cr.toFixed(1)
  const x1s = x.toFixed(1)
  const y1s = y.toFixed(1)
  const x2s = x2.toFixed(1)
  const y2s = y2.toFixed(1)
  const x1c = (x + cr).toFixed(1)
  const x2c = (x2 - cr).toFixed(1)
  const y1c = (y + cr).toFixed(1)
  const y2c = (y2 - cr).toFixed(1)

  return `M ${x1c} ${y1s} L ${x2c} ${y1s} A ${c} ${c} 0 0 1 ${x2s} ${y1c} L ${x2s} ${y2c} A ${c} ${c} 0 0 1 ${x2c} ${y2s} L ${x1c} ${y2s} A ${c} ${c} 0 0 1 ${x1s} ${y2c} L ${x1s} ${y1c} A ${c} ${c} 0 0 1 ${x1c} ${y1s} Z`
}

/** Generate a standalone crisp SVG string for export / PNG rasterization. */
export function renderGrokbotSvgString(config: GrokbotAvatarConfig, size = 512): string {
  const spec = grokbotShapeSpec(config.shape)
  const color = normalizeGrokbotHex(config.color)
  const frame = computeGrokbotFrame(config.shape, config.expression, 'idle', 0, 0)
  const leftPath = eyeShapePath(frame.leftEye, frame.activeExpression, 'left')
  const rightPath = eyeShapePath(frame.rightEye, frame.activeExpression, 'right')
  const darkBody = isNearBlackHex(color)
  const glow = config.glow !== false

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">`,
    '<defs>',
    '<mask id="gb-eye-mask">',
    '<rect x="0" y="0" width="64" height="64" fill="#ffffff" />',
    `<path d="${leftPath}" fill="#000000" />`,
    `<path d="${rightPath}" fill="#000000" />`,
    '</mask>',
    ...(glow
      ? [
          '<radialGradient id="gb-glow" cx="34%" cy="24%" r="74%">',
          '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.28" />',
          '<stop offset="55%" stop-color="#ffffff" stop-opacity="0" />',
          '<stop offset="100%" stop-color="#000000" stop-opacity="0.2" />',
          '</radialGradient>'
        ]
      : []),
    '</defs>',
    darkBody
      ? `<path d="${spec.path}" fill="${color}" />` +
        (glow ? `<path d="${spec.path}" fill="url(#gb-glow)" />` : '') +
        `<path d="${leftPath}" fill="#e4e4e7" />` +
        `<path d="${rightPath}" fill="#e4e4e7" />`
      : `<g mask="url(#gb-eye-mask)"><path d="${spec.path}" fill="${color}" />${glow ? `<path d="${spec.path}" fill="url(#gb-glow)" />` : ''}</g>`,
    '</svg>'
  ].join('')
}

/** Rasterize a Grokbot avatar into a crisp transparent PNG data URL (e.g. for Save PNG). */
export async function exportGrokbotPngDataUrl(config: GrokbotAvatarConfig, size = 512): Promise<string> {
  const svg = renderGrokbotSvgString(config, size)
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)

  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Could not render Grokbot SVG'))
      img.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')

    if (!ctx) {
      throw new Error('Could not initialize canvas')
    }

    ctx.drawImage(img, 0, 0, size, size)

    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
