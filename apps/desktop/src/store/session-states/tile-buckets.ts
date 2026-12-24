/**
 * Where session tabs are stored: one bucket per connection and profile, because same-named profiles on
 * two backends own different sessions (#120106), plus one shared bucket for Bot tabs.
 *
 * Classic works in one profile at a time and shows only its bucket. The Portal title bar lists every
 * agent's chats side by side, so it shows all the buckets of the connection. There the active profile
 * moves whenever a chat with another agent starts, and that must not take tabs away.
 */
import { backendScopeKey } from '@hermes/shared'

import { readJson, writeJson } from '@/lib/storage'

import { normalizeProfileKey } from '../profile'
import type { SessionTile } from '../session-states'
import { parseTileList, type StoredTile } from '../session-tile-identity'

export const TILES_KEY = 'hermes.desktop.sessionTiles.v2'
const LEGACY_TILES_KEY = 'hermes.desktop.sessionTiles.v1'
export const BOTS_TILE_BUCKET = '__bots_workspace__'

export type TileBuckets = Record<string, StoredTile[]>

export interface TileScope {
  /** The active connection and profile's bucket. */
  active: string
  /** Portal: show every profile of the active connection. */
  everyProfile: boolean
}

/** `conn:<id>` of a scoped bucket, or '' for the local connection's bare profile names. */
const connectionPart = (bucket: string): string =>
  bucket.startsWith('conn:') ? bucket.slice(0, bucket.lastIndexOf('::')) : ''

const isShown = (bucket: string, { active, everyProfile }: TileScope): boolean =>
  bucket === BOTS_TILE_BUCKET ||
  bucket === active ||
  (everyProfile && connectionPart(bucket) === connectionPart(active))

/** Name the owner a tab only implied by its bucket, before the active profile can move away from it. */
export function withBucketOwner<T extends StoredTile>(tile: T, bucket: string): T {
  if (tile.ownerRoute || tile.ownerProfile || tile.workspaceMode === 'bots') {
    return tile
  }

  const connection = connectionPart(bucket)
  const profile = connection ? bucket.slice(connection.length + 2) : bucket
  const connectionId = connection.slice('conn:'.length)

  // A direct remote (`url:…`) has no registered connection to name.
  return connectionId && !connectionId.startsWith('url:')
    ? { ...tile, ownerRoute: { connectionId, profile } }
    : { ...tile, ownerProfile: profile }
}

/** The bucket a visible tab is stored in. */
export function bucketOf(tile: StoredTile, { active, everyProfile }: TileScope): string {
  if (tile.workspaceMode === 'bots') {
    return BOTS_TILE_BUCKET
  }

  const profile = tile.ownerRoute?.profile || tile.ownerProfile

  if (!everyProfile || !profile) {
    return active
  }

  const connection = connectionPart(active)

  const owned = tile.ownerRoute
    ? backendScopeKey(tile.ownerRoute.connectionId, normalizeProfileKey(profile))
    : `${connection && `${connection}::`}${normalizeProfileKey(profile)}`

  // A tab routed at another connection stays with the one it was opened from.
  return connectionPart(owned) === connection ? owned : active
}

/** The stored tabs `scope` shows: the active profile's, then the others', then Bot tabs. */
export function shownTiles(buckets: TileBuckets, scope: TileScope): StoredTile[] {
  const others = Object.keys(buckets).filter(
    bucket => bucket !== scope.active && bucket !== BOTS_TILE_BUCKET && isShown(bucket, scope)
  )

  const byId = new Map<string, StoredTile>()

  for (const bucket of [scope.active, ...others, BOTS_TILE_BUCKET]) {
    for (const tile of buckets[bucket] ?? []) {
      if (!byId.has(tile.storedSessionId)) {
        byId.set(tile.storedSessionId, bucket === scope.active ? tile : withBucketOwner(tile, bucket))
      }
    }
  }

  return [...byId.values()]
}

/** Replace what `scope` shows with `tiles`, leaving hidden buckets alone. */
export function storeShownTiles(buckets: TileBuckets, scope: TileScope, tiles: StoredTile[]): void {
  for (const bucket of Object.keys(buckets)) {
    if (isShown(bucket, scope)) {
      delete buckets[bucket]
    }
  }

  for (const tile of tiles) {
    ;(buckets[bucketOf(tile, scope)] ??= []).push(tile)
  }
}

/** After a profile switch: the newly shown tabs, keeping the live copy (with its bound runtime) of each
 *  one that was already on screen. */
export function carryLiveTiles(live: SessionTile[], shown: SessionTile[]): SessionTile[] {
  const byId = new Map(live.map(tile => [tile.storedSessionId, tile]))
  const next = shown.map(tile => {
    const open = byId.get(tile.storedSessionId)

    if (!open || open.ownerRoute || open.ownerProfile) {
      return open ?? tile
    }

    // It leaned on the active profile until now.
    return { ...open, ...(tile.ownerRoute ? { ownerRoute: tile.ownerRoute } : { ownerProfile: tile.ownerProfile }) }
  })

  // Tabs keep their order on screen; newly shown ones follow.
  const rank = new Map(live.map((tile, index) => [tile.storedSessionId, index]))

  return next.sort((a, b) => (rank.get(a.storedSessionId) ?? Infinity) - (rank.get(b.storedSessionId) ?? Infinity) || 0)
}

export function loadTilesByProfile(): TileBuckets {
  const byProfile: TileBuckets = Object.create(null)
  const parsed = readJson<unknown>(TILES_KEY)

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (const [profile, list] of Object.entries(parsed as Record<string, unknown>)) {
      const tiles = parseTileList(list)
      // Existing profile-only buckets belong to the local connection. New
      // remote buckets carry the same backend scope key as the socket pool;
      // never collapse them back into a same-named local profile on reload.
      const separator = profile.lastIndexOf('::')
      const isScopedBucket = profile.startsWith('conn:') && separator > 'conn:'.length

      const key =
        profile === BOTS_TILE_BUCKET
          ? BOTS_TILE_BUCKET
          : isScopedBucket
            ? backendScopeKey(
                profile.slice('conn:'.length, separator),
                normalizeProfileKey(profile.slice(separator + 2))
              )
            : normalizeProfileKey(profile)

      if (tiles.length > 0) {
        const sessionTiles = tiles.filter(tile => tile.workspaceMode !== 'bots')
        const botTiles = tiles.filter(tile => tile.workspaceMode === 'bots')

        for (const tile of sessionTiles) {
          // Old profile-only buckets can contain remote tiles whose owner was
          // already recorded. Preserve those tabs on upgrade; unknown owners
          // stay local rather than being guessed onto another backend.
          const scope = isScopedBucket ? key : backendScopeKey(tile.ownerRoute?.connectionId, key)
          byProfile[scope] = [...(byProfile[scope] ?? []), tile]
        }

        if (botTiles.length > 0) {
          byProfile[BOTS_TILE_BUCKET] = [...(byProfile[BOTS_TILE_BUCKET] ?? []), ...botTiles]
        }
      }
    }
  }

  // Migrate a v1 flat list into the default profile, then retire the key.
  const legacy = parseTileList(readJson<unknown>(LEGACY_TILES_KEY))

  if (legacy.length > 0) {
    const key = normalizeProfileKey('default')
    const sessionTiles = legacy.filter(tile => tile.workspaceMode !== 'bots')
    const botTiles = legacy.filter(tile => tile.workspaceMode === 'bots')

    byProfile[key] = [...(byProfile[key] ?? []), ...sessionTiles]
    byProfile[BOTS_TILE_BUCKET] = [...(byProfile[BOTS_TILE_BUCKET] ?? []), ...botTiles]
  }

  if (byProfile[BOTS_TILE_BUCKET]?.length) {
    byProfile[BOTS_TILE_BUCKET] = [
      ...new Map(byProfile[BOTS_TILE_BUCKET].map(tile => [tile.storedSessionId, tile])).values()
    ]
  }

  writeJson(LEGACY_TILES_KEY, null)

  return byProfile
}
