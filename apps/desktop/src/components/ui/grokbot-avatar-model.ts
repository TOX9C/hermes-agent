import {
  BIBLE_STRONG_CHARACTERS,
  type BibleStrongCharacterId,
  defaultCharacterLook,
  hashProfile,
  isBibleStrongCharacterId
} from './bible-strong-characters'

/**
 * An agent's picked animated avatar: which character it is and the colour of its body, encoded as a
 * `grokbot:` token in `BotMeta.shape` so the pick follows the agent to other machines.
 *
 * `shape`, `expression` and `glow` belong to the avatars these characters replaced. They stay in the
 * token because a machine on an older build still draws from them.
 */

const GROKBOT_SHAPES = [
  'drop', 'squircle', 'cloud', 'circle', 'hexagon', 'clover', 'dome', 'spark', 'cat', 'bean', 'diamond', 'ghost'
] as const

const GROKBOT_EXPRESSIONS = [
  'calm', 'happy', 'curious', 'playful', 'focused', 'sleepy', 'surprised', 'cute'
] as const

export type GrokbotBodyShape = (typeof GROKBOT_SHAPES)[number]
export type GrokbotExpression = (typeof GROKBOT_EXPRESSIONS)[number]
export type GrokbotMood = 'idle' | 'working'

export interface GrokbotAvatarConfig {
  /** The picked character. Absent on a token from an older build: the agent keeps its default face. */
  character?: BibleStrongCharacterId
  color: string
  expression: GrokbotExpression
  glow?: boolean
  shape: GrokbotBodyShape
}

export interface GrokbotColorSpec {
  hex: string
  id: string
  label: string
}

/** Body colours the studio offers. Every one stands out on the near-black shell and on white. */
export const GROKBOT_COLORS: readonly GrokbotColorSpec[] = [
  { id: 'blue', label: 'Blue', hex: '#5b7fe5' },
  { id: 'sky', label: 'Sky', hex: '#4fa9e8' },
  { id: 'teal', label: 'Teal', hex: '#55b6c3' },
  { id: 'green', label: 'Green', hex: '#5fbf7f' },
  { id: 'yellow', label: 'Yellow', hex: '#ffcf24' },
  { id: 'amber', label: 'Amber', hex: '#e69a5c' },
  { id: 'orange', label: 'Orange', hex: '#e6855c' },
  { id: 'red', label: 'Red', hex: '#e65c5c' },
  { id: 'pink', label: 'Pink', hex: '#ffc2e9' },
  { id: 'violet', label: 'Violet', hex: '#9b7bf0' },
  { id: 'slate', label: 'Slate', hex: '#6f7683' },
  { id: 'pearl', label: 'Pearl', hex: '#dbe2f5' }
]

const HEX_6_RE = /^#?([0-9a-f]{6})$/i
const GROKBOT_TOKEN_RE = /^grokbot:([a-z]+):([a-z]+):([0-9a-f]{6})(:flat)?(?::([a-z-]+))?$/i

export function isGrokbotShape(value: null | string | undefined): value is GrokbotBodyShape {
  return GROKBOT_SHAPES.includes(value as GrokbotBodyShape)
}

export function isGrokbotExpression(value: null | string | undefined): value is GrokbotExpression {
  return GROKBOT_EXPRESSIONS.includes(value as GrokbotExpression)
}

export function normalizeGrokbotHex(value: null | string | undefined, fallback = '#1b8dff'): string {
  const match = HEX_6_RE.exec(value?.trim() ?? '')

  return match ? `#${match[1]!.toLowerCase()}` : fallback
}

/** Encode a pick for `BotMeta.shape`: `grokbot:drop:calm:ef4444[:flat][:nova]`. */
export function formatGrokbotShape(config: GrokbotAvatarConfig): string {
  const shape = isGrokbotShape(config.shape) ? config.shape : 'squircle'
  const expression = isGrokbotExpression(config.expression) ? config.expression : 'calm'
  const hex = normalizeGrokbotHex(config.color).slice(1)
  const character = isBibleStrongCharacterId(config.character) ? `:${config.character}` : ''

  return `grokbot:${shape}:${expression}:${hex}${config.glow === false ? ':flat' : ''}${character}`
}

export function parseGrokbotShape(token: null | string | undefined): GrokbotAvatarConfig | null {
  const match = GROKBOT_TOKEN_RE.exec(token?.trim() ?? '')

  if (!match) {
    return null
  }

  const shape = match[1]!.toLowerCase()
  const expression = match[2]!.toLowerCase()
  const character = match[5]?.toLowerCase()

  if (!isGrokbotShape(shape) || !isGrokbotExpression(expression)) {
    return null
  }

  return {
    ...(isBibleStrongCharacterId(character) ? { character } : {}),
    color: `#${match[3]!.toLowerCase()}`,
    expression,
    glow: !match[4],
    shape
  }
}

/** The pick that draws exactly what the agent shows by default, so editing starts from its face. */
export function defaultGrokbotFor(profile: null | string | undefined): GrokbotAvatarConfig {
  const key = (profile ?? '').trim().toLowerCase() || 'agent'
  const look = defaultCharacterLook(key)
  const shape = GROKBOT_SHAPES[hashProfile(key) % GROKBOT_SHAPES.length]!

  return { character: look.id, color: look.color, expression: 'calm', glow: true, shape }
}

/** Another character in another colour. */
export function randomGrokbotConfig(previous: GrokbotAvatarConfig): GrokbotAvatarConfig {
  const pick = <T>(options: readonly T[]): T => options[Math.floor(Math.random() * options.length)]!

  return {
    ...previous,
    character: pick(BIBLE_STRONG_CHARACTERS.filter(entry => entry.id !== previous.character)).id,
    color: pick(GROKBOT_COLORS.filter(entry => entry.hex !== previous.color)).hex
  }
}

/** Rasterize a drawn avatar (the runtime's still SVG) into a transparent PNG data URL. */
export async function exportAvatarPngDataUrl(drawn: SVGSVGElement, size = 512): Promise<string> {
  const copy = drawn.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('width', String(size))
  copy.setAttribute('height', String(size))
  copy.removeAttribute('style')

  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml;charset=utf-8' })
  )

  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not render the avatar'))
      image.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('Could not initialize canvas')
    }

    context.drawImage(image, 0, 0, size, size)

    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}
