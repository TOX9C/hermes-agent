import { type AvatarCharacter, characterOf, type FreePose, type GestureName, stateNames } from '@bible-strong/avatar-core'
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

import { IDLE_TURN_MS, joinIdleLife } from './avatar-idle-life'
import {
  type BibleStrongCharacterId,
  type CharacterLook,
  defaultCharacterLook,
  hashProfile
} from './bible-strong-characters'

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

const CATALOGUE_STATES = new Set(stateNames)

/** Matches `@bible-strong/avatar-react`'s compact cutoff so tiny chrome skips global pointer tracking. */
export const BIBLE_STRONG_POINTER_FOLLOW_MIN_SIZE = 48

// Matches `@bible-strong/avatar-core` gesture lengths (nod 0.5s, bounce 0.62s, spin 0.9s) with margin for rest.
const GESTURE_ACTIVE_MS: Readonly<Record<GestureName, number>> = {
  bounce: 680,
  nod: 560,
  spin: 960
}

/** How long a face takes to turn back to the front before its motion stops. */
const SETTLE_MS = 260

/** States that say "this agent is doing something". Only these move on their own, and they keep
 *  moving under reduced motion: the movement is the status, not decoration. */
const WORKING_STATES = new Set([
  'coding', 'computing', 'controlling', 'dictating', 'listening', 'progress', 'reading', 'receiving', 'running',
  'searching', 'sending', 'spawning', 'streaming', 'thinking', 'uploading', 'waking', 'working', 'writing'
])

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

/** Eyes that read on a body of any colour: white on a dark one, ink on a light one. */
function eyesOn(body: string): AvatarCharacter['colors']['eyes'] {
  const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(body.slice(at, at + 2), 16))

  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 135 ? '#ffffff' : '#111316'
}

const recolored = new Map<string, AvatarCharacter>()

/** The character itself, or a cached copy with another body colour. */
function characterIn(look: CharacterLook): AvatarCharacter {
  const base = resolveCharacter(look.id)

  if (look.color.toLowerCase() === base.colors.body.toLowerCase()) {
    return base
  }

  const key = `${look.id}:${look.color}`
  const cached = recolored.get(key)

  if (cached) {
    return cached
  }

  const body = look.color as AvatarCharacter['colors']['body']
  const character: AvatarCharacter = { ...base, colors: { ...base.colors, body, eyes: eyesOn(body) } }
  recolored.set(key, character)

  return character
}

/** The face an agent has when nobody picked one for it. */
export function bibleStrongCharacterFor(profile?: null | string): CharacterLook & { character: AvatarCharacter } {
  const look = defaultCharacterLook(normalizeProfileKey(profile))

  return { ...look, character: characterIn(look) }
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
  /** Body colour (`#rrggbb`); omit for the character's own. */
  color?: string
  lifecycle?: string
  reaction?: string
  gesture?: GestureName | null
  gestureToken?: number
  selected?: boolean
  hovered?: boolean
  focused?: boolean
  size?: number | string
  /** Never moves: a picture of the character, for pickers. */
  still?: boolean
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  followPointer?: boolean
  children?: ReactNode
}

const FACING_FRONT = [0, 0] as const
/** Held at rest: some characters' idle clips open on a tilted, sideways glance. */
const REST_POSE: FreePose = { position: [0, 0], rotation: [0, 0, 0] }

/**
 * Brings a face to rest instead of stopping it mid-glance. The runtime's `paused` holds whatever
 * frame it is on, which can be eyes at the edge of the head, so when motion ends the face first
 * turns to the front, then a new epoch remounts the renderer on `REST_POSE`.
 */
function useRestingFace(moving: boolean): { epoch: number; settling: boolean } {
  const [state, setState] = useState({ epoch: 0, moving, settling: false })

  if (state.moving !== moving) {
    setState({ epoch: state.epoch, moving, settling: !moving })
  }

  useEffect(() => {
    if (!state.settling) {
      return
    }

    const timer = window.setTimeout(
      () => setState(current => ({ ...current, epoch: current.epoch + 1, settling: false })),
      SETTLE_MS
    )

    return () => window.clearTimeout(timer)
  }, [state.settling])

  return state
}

/** Thin renderer bridge around the published Bible Strong runtime. */
export const BibleStrongAvatar = memo(function BibleStrongAvatar({
  ariaLabel = 'Agent avatar',
  characterId,
  children,
  className,
  color,
  focused = false,
  followPointer = true,
  gesture,
  gestureToken,
  hovered = false,
  lifecycle = 'idle',
  profile,
  reaction,
  selected = false,
  size = '100%',
  still = false,
  style
}: BibleStrongAvatarProps) {
  const avatarRef = useRef<AvatarHandle>(null)
  const paneVisible = usePaneVisible()
  const [localHovered, setLocalHovered] = useState(false)
  const [localFocused, setLocalFocused] = useState(false)
  const [seenGestureToken, setSeenGestureToken] = useState<number | undefined>(undefined)
  const [activeGesture, setActiveGesture] = useState<{ durationMs: number; name: GestureName } | null>(null)
  const wrapperRef = useRef<HTMLSpanElement>(null)
  const [awake, setAwake] = useState(false)
  const { character, id } = useMemo(() => {
    if (!characterId) {
      return bibleStrongCharacterFor(profile)
    }

    return {
      character: color ? characterIn({ color, id: characterId }) : resolveCharacter(characterId),
      id: characterId
    }
  }, [characterId, color, profile])
  const seed = useMemo(() => hashProfile(`${id}:${normalizeProfileKey(profile)}`), [id, profile])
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
  const working = WORKING_STATES.has(mapped.state)
  // The characters are the agents' faces, so they move whatever the system's Reduce Motion setting says.
  // A selected agent greets once and then takes idle turns like the rest: a face that never stops
  // moving costs a frame loop for as long as the chat is open.
  const canMove = paneVisible && !still
  const played = working || isHovered || isFocused || activeGesture !== null
  const motionEnabled = canMove && (played || awake)
  const idles = canMove && !played
  const rest = useRestingFace(motionEnabled)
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
    if (!idles) {
      return
    }

    let timer: number | undefined

    const leave = joinIdleLife({
      element: () => wrapperRef.current,
      wake: () => {
        setAwake(true)
        window.clearTimeout(timer)
        timer = window.setTimeout(() => setAwake(false), IDLE_TURN_MS)
      }
    })

    return () => {
      leave()
      window.clearTimeout(timer)
      setAwake(false)
    }
  }, [idles])

  useEffect(() => {
    if (awake) {
      avatarRef.current?.poke('nod')
    }
  }, [awake])

  useEffect(() => {
    if (selected) {
      setActiveGesture({ durationMs: GESTURE_ACTIVE_MS.bounce, name: 'bounce' })
    }
  }, [selected])

  return (
    <span
      className={className}
      data-character-id={id}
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
      ref={wrapperRef}
      style={wrapperStyle}
    >
      <span
        data-grokbot-mood={lifecycle}
        data-slot="grokbot-avatar"
        style={CONTENTS_STYLE}
      >
        <Avatar
          ariaLabel={ariaLabel}
          character={character}
          followPointer={pointerFollowEnabled}
          forceMotion={motionEnabled || rest.settling}
          key={rest.epoch}
          lookAt={rest.settling ? FACING_FRONT : null}
          paused={!motionEnabled && !rest.settling}
          pose={!motionEnabled && !rest.settling ? REST_POSE : undefined}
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
