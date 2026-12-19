import './agent-orb.css'

import { useStore } from '@nanostores/react'
import type { CSSProperties } from 'react'

import avatarSheet from '@/assets/agent-avatars-sheet.avif'
import { cn } from '@/lib/utils'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  PORTAL_AVATAR_GRID,
  resolvePortalAgentAvatar
} from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

import { GrokbotAvatar } from './grokbot-avatar'
import type { GrokbotAvatarConfig, GrokbotMood } from './grokbot-avatar-model'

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

/** Circular cyanotype artwork orb, uploaded photo, or animated Grokbot silhouette (HADESK-232/233). */
export function AgentOrb({
  className,
  color,
  connectionId,
  grokbot,
  image,
  index,
  inverted,
  mood = 'idle',
  profile,
  shape,
  size
}: AgentOrbProps) {
  const storedAvatars = useStore($portalAgentAvatars)
  useStore($portalAgentPhotos)
  const profileColors = useStore($profileColors)
  const resolved = resolvePortalAgentAvatar(
    profile,
    storedAvatars,
    profileColors,
    {
      ...(color !== undefined ? { color } : {}),
      ...(grokbot !== undefined ? { grokbot } : {}),
      ...(image !== undefined ? { image } : {}),
      ...(index !== undefined ? { index } : {}),
      ...(inverted !== undefined ? { inverted } : {}),
      ...(shape !== undefined ? { shape } : {})
    },
    connectionId
  )

  const showGrokbot = Boolean(resolved.grokbot && !resolved.image)
  const row = Math.floor(resolved.index / PORTAL_AVATAR_GRID)
  const col = resolved.index % PORTAL_AVATAR_GRID
  const posX = `${(col / (PORTAL_AVATAR_GRID - 1)) * 100}%`
  const posY = `${(row / (PORTAL_AVATAR_GRID - 1)) * 100}%`
  const style: CSSProperties = {
    ...(size ? { height: size, width: size } : {}),
    ['--agent-orb-mask' as string]: showGrokbot && resolved.grokbot ? resolved.grokbot.color : resolved.mask.token
  }

  return (
    <span
      aria-hidden
      className={cn('portal-agent-orb', className)}
      data-avatar-index={resolved.image || showGrokbot ? undefined : resolved.index}
      data-grokbot={showGrokbot ? 'true' : undefined}
      data-inverted={resolved.inverted && !resolved.image && !showGrokbot ? 'true' : undefined}
      data-mask={resolved.mask.id}
      data-slot="agent-orb"
      style={style}
    >
      {resolved.image ? (
        <img alt="" className="portal-agent-orb-photo" src={resolved.image} />
      ) : showGrokbot && resolved.grokbot ? (
        <GrokbotAvatar config={resolved.grokbot} mood={mood} seed={profile} />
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
}
