/**
 * Who each agent is drawn as: the ten animated characters, the body colours the Avatar Studio
 * offers, and the default look of an agent nobody has customised. No drawing data lives here, so
 * the avatar store can validate a synced pick without loading the character files.
 */

export const BIBLE_STRONG_CHARACTERS = [
  { id: 'strobi', label: 'Strobi', color: '#5b7fe5' },
  { id: 'freddy', label: 'Freddy', color: '#e6855c' },
  { id: 'citrus', label: 'Citrus', color: '#ffcf24' },
  { id: 'nova', label: 'Nova', color: '#55b6c3' },
  { id: 'grok-bot', label: 'Grok', color: '#6f7683' },
  { id: 'sunee', label: 'Sunee', color: '#e69a5c' },
  { id: 'kirby', label: 'Kirby', color: '#ffc2e9' },
  { id: 'cloudee', label: 'Cloudee', color: '#c9cbcf' },
  { id: 'cubee', label: 'Cubee', color: '#e65c5c' },
  { id: 'onee', label: 'Onee', color: '#dbe2f5' }
] as const

export type BibleStrongCharacterId = (typeof BIBLE_STRONG_CHARACTERS)[number]['id']

/** One agent's face: a character and the colour of its body. */
export interface CharacterLook {
  color: string
  id: BibleStrongCharacterId
}

const CHARACTER_COLOR = new Map<string, string>(BIBLE_STRONG_CHARACTERS.map(entry => [entry.id, entry.color]))

export function isBibleStrongCharacterId(value: unknown): value is BibleStrongCharacterId {
  return typeof value === 'string' && CHARACTER_COLOR.has(value)
}

const VIOLET = '#9b7bf0'
const GREEN = '#5fbf7f'

/** Body colours a repeated character can wear. Each reads on the near-black shell and on white. */
const TINTS = [VIOLET, GREEN, '#e672a8', '#4fa9e8', '#d9a62e'] as const

const own = (id: BibleStrongCharacterId): CharacterLook => ({ color: CHARACTER_COLOR.get(id)!, id })

/** Known agents, by profile name (display names that differ are listed too). No two agents that
 *  live in one roster share a look: there are more agents than characters, so the last ones wear a
 *  character in another colour. */
const PROFILE_LOOKS: Readonly<Record<string, CharacterLook>> = {
  'agent-inbox': { color: GREEN, id: 'cloudee' },
  chief: own('onee'),
  'chief-of-staff': own('onee'),
  default: own('strobi'),
  'dev-1': own('freddy'),
  'dev-2': own('nova'),
  'dev-3': { color: GREEN, id: 'cubee' },
  'dev-lead': { color: VIOLET, id: 'strobi' },
  'dr-eggbot-v2': own('citrus'),
  dusty: own('cloudee'),
  hermes: own('strobi'),
  hoot: own('cubee'),
  mochi: { color: VIOLET, id: 'onee' },
  poteto: own('kirby'),
  research: own('grok-bot'),
  review: own('sunee'),
  'uni-scout': own('cubee'),
  yolk: own('citrus')
}

/** Deterministic FNV-1a hash, shared by default looks and each avatar's animation seed. */
export function hashProfile(profile: string): number {
  let hash = 2166136261

  for (let index = 0; index < profile.length; index += 1) {
    hash = Math.imul(hash ^ profile.charCodeAt(index), 16777619)
  }

  return hash >>> 0
}

/** The look of an agent with no pick of its own. `profile` is a normalized profile key. */
export function defaultCharacterLook(profile: string): CharacterLook {
  const key = profile.toLowerCase().replace(/[\s_]+/g, '-')
  const known = PROFILE_LOOKS[key]

  if (known) {
    return known
  }

  // Character and colour come from different parts of the hash, so unknown agents spread over every
  // combination instead of only the ten characters.
  const hash = hashProfile(key)
  const base = own(BIBLE_STRONG_CHARACTERS[hash % BIBLE_STRONG_CHARACTERS.length]!.id)
  const tint = Math.floor(hash / BIBLE_STRONG_CHARACTERS.length) % (TINTS.length + 1)

  return tint === 0 ? base : { ...base, color: TINTS[tint - 1]! }
}
