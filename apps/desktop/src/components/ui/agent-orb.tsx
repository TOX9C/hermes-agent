import './agent-orb.css'

import { type CSSProperties, memo, useMemo } from 'react'

import avatarSheet from '@/assets/agent-avatars-sheet.avif'
import { useStoresSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  PORTAL_AVATAR_GRID,
  portalAgentAvatarKey,
  resolvePortalAgentAvatar
} from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

import { BIBLE_STRONG_POINTER_FOLLOW_MIN_SIZE, BibleStrongAvatar } from './bible-strong-avatar'
import { formatGrokbotShape, type GrokbotAvatarConfig, type GrokbotMood } from './grokbot-avatar-model'

export interface AgentOrbProps {
  /** Agent/profile name used to resolve stored artwork, invert flag, and mask color. */
  profile?: null | string
  /** Optional explicit color (hex/hsl or mask id) overriding `$profileColors`. */
  color?: null | string
  /** Optional explicit artwork index (0..255) overriding stored/hashed artwork. */
  index?: number
  /** Optional explicit invert toggle (Figma 17032:1384). */
  inverted?: boolean
  /** Optional explicit animated Grokbot character overriding stored avatar. */
  grokbot?: GrokbotAvatarConfig | null
  /** Animation mood when rendering a Grokbot avatar (`idle` or `working`). */
  mood?: GrokbotMood
  /** Optional Hermes reaction mapped to a reference-runtime state and gesture. */
  reaction?: string
  /** Optional explicit reference-runtime gesture. */
  gesture?: 'bounce' | 'nod' | 'spin' | null
  /** Increment this value to trigger the explicit gesture again. */
  gestureToken?: number
  /** Poke the reference avatar when this selection state becomes true. */
  selected?: boolean
  /** Keep the reference avatar awake while its enclosing row is hovered. */
  hovered?: boolean
  /** Keep the reference avatar awake while its enclosing row has keyboard focus. */
  focused?: boolean
  /** Optional synced `BotMeta.shape` (`orb:<index>` / `orb:<index>:inv` / `grokbot:...`). */
  shape?: null | string
  /** Optional custom uploaded/generated image URL; when set, renders circular photo. */
  image?: null | string
  /** Optional owning connection: its appearance record wins over the bare (legacy) one. */
  connectionId?: null | string
  /** Edge in px; omit to let CSS class dimensions drive the circle size. */
  size?: number
  className?: string
}

const AVATAR_STORES = [$portalAgentAvatars, $portalAgentPhotos, $profileColors] as const

/** Circular cyanotype artwork orb, uploaded photo, or animated Grokbot silhouette (HADESK-232/233). */
export const AgentOrb = memo(function AgentOrb({
  className,
  color,
  connectionId,
  focused,
  grokbot,
  gesture,
  gestureToken,
  hovered,
  image,
  index,
  inverted,
  mood = 'idle',
  profile,
  reaction,
  selected,
  shape,
  size
}: AgentOrbProps) {
  const overrides = useMemo(
    () => ({
      ...(color !== undefined ? { color } : {}),
      ...(grokbot !== undefined ? { grokbot } : {}),
      ...(image !== undefined ? { image } : {}),
      ...(index !== undefined ? { index } : {}),
      ...(inverted !== undefined ? { inverted } : {}),
      ...(shape !== undefined ? { shape } : {})
    }),
    [color, grokbot, image, index, inverted, shape]
  )

  // Subscribe narrowly to a primitive signature of THIS agent's resolved appearance so
  // editing or loading another agent's avatar/photo/color never re-renders sibling orbs.
  const signature = useStoresSelector(AVATAR_STORES, () => {
    const r = resolvePortalAgentAvatar(
      profile,
      $portalAgentAvatars.get(),
      $profileColors.get(),
      overrides,
      connectionId
    )

    return `${r.image ?? ''}\0${r.index}\0${r.inverted ? 1 : 0}\0${r.mask.id}\0${r.mask.token}\0${r.grokbot ? formatGrokbotShape(r.grokbot) : ''}`
  })

  const resolved = useMemo(() => {
    void signature

    return resolvePortalAgentAvatar(profile, $portalAgentAvatars.get(), $profileColors.get(), overrides, connectionId)
  }, [connectionId, overrides, profile, signature])

  const storedKey = profile?.trim() ? portalAgentAvatarKey(profile, connectionId) : null
  const hasStoredAppearance = Boolean(storedKey && Object.hasOwn($portalAgentAvatars.get(), storedKey))
  // Stored Grokbot presets still need the reference avatar renderer. The
  // stored-appearance guard only applies to cyanotype artwork, where the
  // fallback Bible Strong avatar would otherwise replace an explicit pick.
  const showBibleStrong = Boolean(!resolved.image && profile?.trim() && (resolved.grokbot !== null || !hasStoredAppearance))
  const hasLegacyGrokbot = Boolean(resolved.grokbot && !resolved.image)
  const row = Math.floor(resolved.index / PORTAL_AVATAR_GRID)
  const col = resolved.index % PORTAL_AVATAR_GRID
  const posX = `${(col / (PORTAL_AVATAR_GRID - 1)) * 100}%`
  const posY = `${(row / (PORTAL_AVATAR_GRID - 1)) * 100}%`
  const style: CSSProperties = {
    ...(size ? { height: size, width: size } : {}),
    ['--agent-orb-mask' as string]: hasLegacyGrokbot && resolved.grokbot ? resolved.grokbot.color : resolved.mask.token
  }

  return (
    <span
      aria-hidden={showBibleStrong ? undefined : true}
      className={cn('portal-agent-orb', className)}
      data-avatar-index={resolved.image || showBibleStrong ? undefined : resolved.index}
      data-bible-strong={showBibleStrong ? 'true' : undefined}
      data-grokbot={hasLegacyGrokbot ? 'true' : undefined}
      data-inverted={resolved.inverted && !resolved.image && !showBibleStrong ? 'true' : undefined}
      data-mask={resolved.mask.id}
      data-slot="agent-orb"
      style={style}
    >
      {resolved.image ? (
        <img alt="" className="portal-agent-orb-photo" src={resolved.image} />
      ) : showBibleStrong ? (
        <BibleStrongAvatar
          focused={focused}
          followPointer={typeof size === 'number' && size >= BIBLE_STRONG_POINTER_FOLLOW_MIN_SIZE}
          gesture={gesture}
          gestureToken={gestureToken}
          hovered={hovered}
          legacyShape={resolved.grokbot?.shape ?? shape ?? undefined}
          lifecycle={mood}
          profile={profile}
          reaction={reaction}
          selected={selected}
          size={size ?? '100%'}
        />
      ) : (
        <>
          <span
            className="portal-agent-orb-art"
            style={{
              backgroundImage: `url(${avatarSheet})`,
              backgroundPosition: `${posX} ${posY}`
            }}
          />
          <span className="portal-agent-orb-tint" />
        </>
      )}
    </span>
  )
})
