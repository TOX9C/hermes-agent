import { atom } from 'nanostores'

import type { useSessionActions } from '@/app/session/hooks/use-session-actions'
import { $workspaceMode, $workspaceNewSessionTarget, $workspaceOwnerKey } from '@/components/pane-shell/workspace-scope'
import { type AgentProfileRoute, normalizeProfileKey } from '@/store/profile'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $botChatScopes, $sessionTiles } from '@/store/session-states'
import { $portalShell } from '@/store/shell-variant'

import type { NewSessionSplitHandler } from './new-session-drag'
import { frontUntouchedDraftTab, frontUntouchedDraftTabOf } from './reuse-draft-tab'

type OpenNewSessionTile = ReturnType<typeof useSessionActions>['openNewSessionTile']
type TabTarget = Parameters<NewSessionSplitHandler>[1]

/** The tab-strip "+" / ⌘T create, which has no explicit owner. */
const DEFAULT_TAB_KEY = 'default'

/** Which new-tab creates are still waiting on `session.create`, by `newSessionTabKey`. A draft
 *  tab only exists once the create answers, which over a remote or busy gateway takes long
 *  enough to read as a dead click; the "+" that started it reads this to show it is working. */
export const $pendingNewSessionTabs = atom<ReadonlySet<string>>(new Set())

/** The identity of a new-tab request: same owner, same folder, same drop slot = same tab. */
export function newSessionTabKey(target?: TabTarget): string {
  if (!target) {
    return DEFAULT_TAB_KEY
  }

  const route: AgentProfileRoute | null | undefined = target.route

  return JSON.stringify([
    route?.connectionId ?? null,
    normalizeProfileKey(route?.targetProfile || route?.profile || target.profile) ?? null,
    target.cwd ?? null,
    target.anchor ?? null,
    target.before ?? null
  ])
}

const pendingCreates = new Map<string, Promise<void>>()

/** Run `create` unless one for `key` is still in flight. Clicks made while the first create waits
 *  on the gateway belong to that pending tab (the create fronts it when it lands) rather than each
 *  minting a twin "Untitled chat". Clears on success or failure, so a failed create never latches. */
function singleFlight(key: string, create: () => Promise<void>): void {
  if (pendingCreates.has(key)) {
    return
  }

  const publish = () => $pendingNewSessionTabs.set(new Set(pendingCreates.keys()))

  const pending = create().finally(() => {
    if (pendingCreates.get(key) === pending) {
      pendingCreates.delete(key)
      publish()
    }
  })

  pendingCreates.set(key, pending)
  publish()
}

interface TabAgent {
  route: AgentProfileRoute
  workspaceOwnerKey: string
}

/** The agent whose chat is in front. The Portal title bar shows every agent's tabs side by side, so
 *  "+" follows the tab on screen, not the agent last picked in the sidebar. */
function tabInFrontAgent(): null | TabAgent {
  const storedId = $portalShell.get() ? $focusedStoredSessionId.get() : null

  if (!storedId) {
    return null
  }

  const scope =
    $sessionTiles.get().find(tile => tile.storedSessionId === storedId) ?? $botChatScopes.get()[storedId]

  return scope?.workspaceMode === 'bots' && scope.ownerRoute && scope.workspaceOwnerKey
    ? { route: scope.ownerRoute, workspaceOwnerKey: scope.workspaceOwnerKey }
    : null
}

/** The agent Bot Mode has selected, when it names an exact route. */
function workspaceAgent(): null | TabAgent {
  const workspaceOwnerKey = $workspaceOwnerKey.get()
  const target = $workspaceNewSessionTarget.get()

  return $workspaceMode.get() === 'bots' && target?.kind === 'route' && workspaceOwnerKey
    ? { route: target.route, workspaceOwnerKey }
    : null
}

/**
 * The tab-strip "+" and ⌘T: open a new session as its own tab (stacked into
 * the workspace zone) WITHOUT polluting the session list. Created
 * `listed: false`, so each new tab's in-memory session stays out of the
 * sidebar until its first message persists a turn and a refresh surfaces it —
 * Cursor-style. Several may be open, but only one blank: an untouched draft
 * (main or a tab) of the default owner is fronted instead of minting a
 * twin, and so is a draft still being created (#145594).
 *
 * An agent's chat in front (Portal) or Bot Mode aims the "+" at that agent's own profile, and only
 * one blank per agent is kept there too. Anything short of
 * an exact route — a group chat's `blocked` target, an orphaned roster row —
 * falls THROUGH to the ordinary session rather than refusing: the main strip
 * carries plain session tabs alongside bot chats, so a "+" there must never
 * be dead just because the sidebar's current selection has nowhere to route.
 */
export function openNewSessionTab(openNewSessionTile: OpenNewSessionTile): void {
  const agent = tabInFrontAgent() ?? workspaceAgent()

  if (agent) {
    const { route, workspaceOwnerKey } = agent
    const key = `${workspaceOwnerKey} ${newSessionTabKey({ route })}`

    if (pendingCreates.has(key) || frontUntouchedDraftTabOf({ profile: route.profile, route, workspaceOwnerKey })) {
      return
    }

    singleFlight(key, () =>
      openNewSessionTile('center', {
        listed: false,
        route,
        workspaceScope: { ownerRoute: route, workspaceMode: 'bots', workspaceOwnerKey }
      })
    )

    return
  }

  if (pendingCreates.has(DEFAULT_TAB_KEY) || frontUntouchedDraftTab()) {
    return
  }

  singleFlight(DEFAULT_TAB_KEY, () => openNewSessionTile('center', { listed: false }))
}

/**
 * A sidebar New chat that stacks a tab (an agent card's "+" while main holds a chat, or a center
 * drop): the same unlisted draft tab, single-flight per target like the tab-strip "+", so a
 * second click during a slow `session.create` does not open a twin.
 *
 * A project's "+" is not latched: each click arms its own pending project claim before it gets
 * here, and only the create that carries a claim clears it, so a joined click would strand its
 * claim (a phantom "New chat" row), and folderless projects of one agent share a key.
 */
export function openNewSessionTabFor(openNewSessionTile: OpenNewSessionTile, target?: TabTarget): void {
  const create = () => openNewSessionTile('center', { ...target, listed: false })

  if (target?.claimPendingProject) {
    void create()

    return
  }

  const key = newSessionTabKey(target)
  // A drop names its place in the strip, so only a click may land on the agent's blank tab.
  const clicked = !target?.anchor && !target?.before

  if (
    clicked &&
    target?.profile &&
    !pendingCreates.has(key) &&
    frontUntouchedDraftTabOf({ profile: target.profile, route: target.route ?? null }, target.cwd)
  ) {
    return
  }

  singleFlight(key, create)
}
