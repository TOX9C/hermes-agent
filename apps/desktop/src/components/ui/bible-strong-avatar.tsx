import { type AvatarCharacter, characterOf, type GestureName, stateNames } from '@bible-strong/avatar-core'
import { Avatar, type AvatarHandle } from '@bible-strong/avatar-react'
import {
  type CSSProperties,
  type FocusEvent,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import citrusDefinition from '@/assets/bible-strong/citrus.avatar.json'
import cloudeeDefinition from '@/assets/bible-strong/cloudee.avatar.json'
import cubeeDefinition from '@/assets/bible-strong/cubee.avatar.json'
import freddyDefinition from '@/assets/bible-strong/freddy.avatar.json'
import grokBotDefinition from '@/assets/bible-strong/grok-bot.avatar.json'
import kirbyDefinition from '@/assets/bible-strong/kirby.avatar.json'
import novaDefinition from '@/assets/bible-strong/nova.avatar.json'
import oneeDefinition from '@/assets/bible-strong/onee.avatar.json'
import strobiDefinition from '@/assets/bible-strong/Strobi.avatar.json'
import suneeDefinition from '@/assets/bible-strong/sunee.avatar.json'
import { usePaneVisible } from '@/components/pane-shell/pane-visibility'
import { normalizeProfileKey } from '@/store/profile'

export type BibleStrongCharacterId =
  | 'citrus'
  | 'cloudee'
  | 'cubee'
  | 'freddy'
  | 'grok-bot'
  | 'kirby'
  | 'nova'
  | 'onee'
  | 'strobi'
  | 'sunee'

const RAW_CHARACTER_DEFINITIONS: Readonly<Record<BibleStrongCharacterId, unknown>> = {
  citrus: citrusDefinition,
  cloudee: cloudeeDefinition,
  cubee: cubeeDefinition,
  freddy: freddyDefinition,
  'grok-bot': grokBotDefinition,
  kirby: kirbyDefinition,
  nova: novaDefinition,
  onee: oneeDefinition,
  strobi: strobiDefinition,
  sunee: suneeDefinition
}

const characterCache = new Map<BibleStrongCharacterId, AvatarCharacter>()

const resolveCharacter = (id: BibleStrongCharacterId): AvatarCharacter => {
  const cached = characterCache.get(id)
  if (cached) {
    return cached
  }
  const parsed = characterOf(RAW_CHARACTER_DEFINITIONS[id])
  characterCache.set(id, parsed)
  return parsed
}

/** The repository characters, normalized lazily once per id through its own authoritative parser. */
export const BIBLE_STRONG_CHARACTER_REGISTRY: Readonly<Record<BibleStrongCharacterId, AvatarCharacter>> = (() => {
  const registry = {} as Record<BibleStrongCharacterId, AvatarCharacter>
  for (const id of Object.keys(RAW_CHARACTER_DEFINITIONS) as BibleStrongCharacterId[]) {
    Object.defineProperty(registry, id, {
      enumerable: true,
      get: () => resolveCharacter(id)
    })
  }
  return registry
})()

const WRAPPER_BASE_STYLE: CSSProperties = {
  contain: 'layout style',
  display: 'inline-flex',
  height: '100%',
  lineHeight: 0,
  width: '100%'
}

const CONTENTS_STYLE: CSSProperties = { display: 'contents' }

const CHARACTER_IDS = [
  'strobi',
  'freddy',
  'citrus',
  'nova',
  'grok-bot',
  'sunee',
  'kirby',
  'cloudee',
  'cubee',
  'onee'
] as const satisfies readonly BibleStrongCharacterId[]

const PROFILE_CHARACTER_OVERRIDES: Readonly<Record<string, BibleStrongCharacterId>> = {
  'agent-inbox': 'citrus',
  chief: 'onee',
  'chief-of-staff': 'onee',
  default: 'strobi',
  dusty: 'cloudee',
  hermes: 'strobi',
  hoot: 'freddy',
  mochi: 'nova',
  poteto: 'kirby',
  research: 'grok-bot',
  review: 'sunee',
  yolk: 'cubee'
}
const CATALOGUE_STATES = new Set(stateNames)

/** Matches `@bible-strong/avatar-react`'s compact cutoff so tiny chrome skips global pointer tracking. */
export const BIBLE_STRONG_POINTER_FOLLOW_MIN_SIZE = 48

// Matches `@bible-strong/avatar-core` gesture lengths (nod 0.5s, bounce 0.62s, spin 0.9s) with margin for rest.
const GESTURE_ACTIVE_MS: Readonly<Record<GestureName, number>> = {
  bounce: 680,
  nod: 560,
  spin: 960
}

const LIFECYCLE_TO_STATE: Readonly<Record<string, string>> = {
  idle: 'idle',
  starting: 'working',
  busy: 'working',
  listening: 'listening',
  thinking: 'thinking',
  streaming: 'streaming',
  searching: 'searching',
  reading: 'reading',
  working: 'working',
  coding: 'coding',
  running: 'running',
  computing: 'computing',
  controlling: 'controlling',
  waiting: 'waiting',
  needs_input: 'waiting',
  blocked: 'blocked',
  stalled: 'blocked',
  finished: 'finished',
  done: 'finished',
  settled: 'finished',
  failed: 'failed',
  error: 'failed',
  unknown: 'idle',
  sleeping: 'sleeping',
  waking: 'waking',
  progress: 'progress',
  spawning: 'spawning',
  dictating: 'dictating',
  sending: 'sending',
  receiving: 'receiving',
  uploading: 'uploading',
  writing: 'writing',
  alerting: 'alerting',
  notifying: 'notifying'
}

const REACTION_TO_STATE: Readonly<Record<string, string>> = {
  approve: 'approving',
  approving: 'approving',
  celebrate: 'celebrate',
  celebrating: 'celebrate',
  confused: 'confused',
  error: 'failed',
  excited: 'excited',
  failed: 'failed',
  negative: 'failed',
  happy: 'happy',
  positive: 'happy',
  success: 'finished',
  surprised: 'surprised'
}

const REACTION_TO_GESTURE: Readonly<Record<string, GestureName>> = {
  bounce: 'bounce',
  celebrate: 'spin',
  focus: 'nod',
  attention: 'nod',
  nod: 'nod',
  positive: 'bounce',
  selected: 'bounce',
  spin: 'spin',
  success: 'bounce'
}

const normalizeSignal = (value: string | undefined): string =>
  value
    ?.trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_') ?? ''

const hashProfile = (profile: string): number => {
  let hash = 2166136261

  for (let index = 0; index < profile.length; index += 1) {
    hash = Math.imul(hash ^ profile.charCodeAt(index), 16777619)
  }

  return hash >>> 0
}

/** Resolve a stable repository character for a Hermes profile. */
export function bibleStrongCharacterFor(profile?: null | string): {
  id: BibleStrongCharacterId
  character: AvatarCharacter
} {
  const key = normalizeProfileKey(profile)
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
  const id = PROFILE_CHARACTER_OVERRIDES[key] ?? CHARACTER_IDS[hashProfile(key) % CHARACTER_IDS.length]

  return { id, character: BIBLE_STRONG_CHARACTER_REGISTRY[id] }
}

/** Translate Hermes lifecycle and reaction names into the reference runtime catalogue. */
export function mapHermesAvatarSignals(
  lifecycle?: string,
  reaction?: string
): { gesture: GestureName | null; state: string } {
  const lifecycleKey = normalizeSignal(lifecycle)
  const reactionKey = normalizeSignal(reaction)
  const requestedState = REACTION_TO_STATE[reactionKey] ?? LIFECYCLE_TO_STATE[lifecycleKey] ?? 'idle'
  const state = CATALOGUE_STATES.has(requestedState) ? requestedState : 'idle'
  const gesture = REACTION_TO_GESTURE[reactionKey] ?? null

  return { gesture, state }
}

export interface BibleStrongAvatarProps {
  profile?: null | string
  characterId?: BibleStrongCharacterId
  lifecycle?: string
  reaction?: string
  gesture?: GestureName | null
  gestureToken?: number
  selected?: boolean
  hovered?: boolean
  focused?: boolean
  size?: number | string
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  followPointer?: boolean
  legacyShape?: string
  children?: ReactNode
}

/** Thin renderer bridge around the published Bible Strong runtime. */
export const BibleStrongAvatar = memo(function BibleStrongAvatar({
  ariaLabel = 'Agent avatar',
  characterId,
  children,
  className,
  focused = false,
  followPointer = true,
  gesture,
  gestureToken,
  hovered = false,
  legacyShape,
  lifecycle = 'idle',
  profile,
  reaction,
  selected = false,
  size = '100%',
  style
}: BibleStrongAvatarProps) {
  const avatarRef = useRef<AvatarHandle>(null)
  const paneVisible = usePaneVisible()
  const [localHovered, setLocalHovered] = useState(false)
  const [localFocused, setLocalFocused] = useState(false)
  const [seenGestureToken, setSeenGestureToken] = useState<number | undefined>(undefined)
  const [activeGesture, setActiveGesture] = useState<{ durationMs: number; name: GestureName } | null>(null)
  const character = useMemo(() => {
    const resolved = bibleStrongCharacterFor(profile)
    return characterId ? { id: characterId, character: BIBLE_STRONG_CHARACTER_REGISTRY[characterId] } : resolved
  }, [characterId, profile])
  const seed = useMemo(() => hashProfile(`${character.id}:${normalizeProfileKey(profile)}`), [character.id, profile])
  const mapped = useMemo(() => mapHermesAvatarSignals(lifecycle, reaction), [lifecycle, reaction])
  const requestedGesture = gesture ?? mapped.gesture ?? 'nod'

  if (gestureToken !== seenGestureToken) {
    setSeenGestureToken(gestureToken)
    if (gestureToken !== undefined) {
      setActiveGesture({ durationMs: GESTURE_ACTIVE_MS[requestedGesture], name: requestedGesture })
    }
  }

  const isHovered = hovered || localHovered
  const isFocused = focused || localFocused
  const motionEnabled = paneVisible && (selected || isHovered || isFocused || activeGesture !== null)
  const pointerFollowEnabled =
    motionEnabled && followPointer && (typeof size !== 'number' || size >= BIBLE_STRONG_POINTER_FOLLOW_MIN_SIZE)
  const wrapperStyle = useMemo(
    () => (style ? { ...WRAPPER_BASE_STYLE, ...style } : WRAPPER_BASE_STYLE),
    [style]
  )
  const handlePointerEnter = useCallback(() => setLocalHovered(true), [])
  const handlePointerLeave = useCallback(() => setLocalHovered(false), [])
  const handlePointerCancel = useCallback(() => setLocalHovered(false), [])
  const handleFocus = useCallback(() => setLocalFocused(true), [])
  const handleBlur = useCallback((event: FocusEvent<HTMLSpanElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setLocalFocused(false)
    }
  }, [])
  const handleClick = useCallback(() => {
    setActiveGesture({ durationMs: GESTURE_ACTIVE_MS.bounce, name: 'bounce' })
  }, [])

  const interactionGesture = mapped.gesture ?? 'nod'

  useEffect(() => {
    if (isHovered) {
      avatarRef.current?.poke(interactionGesture)
    }
  }, [interactionGesture, isHovered])

  useEffect(() => {
    if (isFocused) {
      avatarRef.current?.poke(interactionGesture)
    }
  }, [interactionGesture, isFocused])

  useEffect(() => {
    if (!activeGesture) {
      return
    }

    avatarRef.current?.poke(activeGesture.name)
    const timer = window.setTimeout(() => {
      setActiveGesture(current => (current === activeGesture ? null : current))
    }, activeGesture.durationMs)

    return () => window.clearTimeout(timer)
  }, [activeGesture])

  useEffect(() => {
    if (selected) {
      avatarRef.current?.poke('bounce')
    }
  }, [selected])

  return (
    <span
      className={className}
      data-character-id={character.id}
      data-motion-active={motionEnabled ? 'true' : undefined}
      data-runtime-marker="bible-strong"
      data-slot="bible-strong-avatar"
      data-state={mapped.state}
      onBlur={handleBlur}
      onClick={handleClick}
      onFocus={handleFocus}
      onPointerCancel={handlePointerCancel}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      style={wrapperStyle}
    >
      <span
        data-grokbot-mood={lifecycle}
        data-grokbot-shape={legacyShape}
        data-slot="grokbot-avatar"
        style={CONTENTS_STYLE}
      >
        <Avatar
          ariaLabel={ariaLabel}
          character={character.character}
          followPointer={pointerFollowEnabled}
          forceMotion={motionEnabled}
          paused={!motionEnabled}
          ref={avatarRef}
          seed={seed}
          size={size}
          state={mapped.state}
        />
      </span>
      {children}
    </span>
  )
})
