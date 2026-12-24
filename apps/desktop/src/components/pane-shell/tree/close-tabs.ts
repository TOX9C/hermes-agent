/** The tab menu's close verbs: Close others, Close to the right and Close all. */
import { $portalShell } from '@/store/shell-variant'

import { allPaneIds, findGroupOfPane } from './model'
import { paneCloser } from './pane-handlers'
import { $layoutTree, closeTabPane, isHideOnlyPane, isUncloseablePane, shownPanesInGroup } from './store'

/** Closeable siblings of `paneId` among the tabs its strip PAINTS (a toggled-off tool tab stays in
 *  `group.panes`), split by position — the tab menu's Close-others / to-the-right verbs. */
function closeableTreeSiblings(paneId: string): { others: string[]; right: string[] } {
  const tree = $layoutTree.get()
  const panes = shownPanesInGroup((tree ? findGroupOfPane(tree, paneId) : null) ?? { panes: [] })
  const idx = panes.indexOf(paneId)

  return {
    others: closingOrder(panes.filter(id => id !== paneId && isCloseableTab(id))),
    right: closingOrder(panes.filter((id, i) => i > idx && isCloseableTab(id)))
  }
}

/** A tab the close verbs may take. The Portal title bar gives the main chat's tab a ✕ like any other,
 *  so there its pane, which cannot leave the tree, counts through the closer its store registered. */
const isCloseableTab = (paneId: string): boolean =>
  !isHideOnlyPane(paneId) &&
  (!isUncloseablePane(paneId) || ($portalShell.get() && Boolean(paneCloser(paneId))))

/** Main last: closing it moves the next tab into its place, which must be one that stays. */
const closingOrder = (paneIds: string[]): string[] => [
  ...paneIds.filter(id => !isUncloseablePane(id)),
  ...paneIds.filter(isUncloseablePane)
]

/** Closeable-tab counts for a tab's menu enablement (`all` includes self). */
export function treeTabCloseTargets(paneId: string): { all: number; others: number; right: number } {
  const { others, right } = closeableTreeSiblings(paneId)

  return {
    all: others.length + (isCloseableTab(paneId) ? 1 : 0),
    others: others.length,
    right: right.length
  }
}

export function closeOtherTreeTabs(paneId: string): void {
  closeableTreeSiblings(paneId).others.forEach(closeTabPane)
}

export function closeTreeTabsToRight(paneId: string): void {
  closeableTreeSiblings(paneId).right.forEach(closeTabPane)
}

/** Close every closeable tab in `paneId`'s strip (the uncloseable workspace stays). `closeFirst` closes
 *  some of them its own way; the strip is read before it runs, since it may take `paneId` itself. */
export function closeAllTreeTabs(paneId: string, closeFirst?: (paneId: string) => void): void {
  const tree = $layoutTree.get()
  const panes = shownPanesInGroup((tree ? findGroupOfPane(tree, paneId) : null) ?? { panes: [] })

  const closing = closingOrder(panes.filter(isCloseableTab))

  closeFirst?.(paneId)
  const after = $layoutTree.get()
  const left = new Set(after ? allPaneIds(after) : [])
  closing.filter(id => left.has(id)).forEach(closeTabPane)
}
