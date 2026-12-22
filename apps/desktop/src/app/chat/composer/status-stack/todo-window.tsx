import { type ReactNode, useState } from 'react'

import { useI18n } from '@/i18n'
import type { ComposerStatusItem } from '@/store/composer-status'

/** Task rows the tray shows before the rest wait behind "Show all". */
export const TODO_WINDOW_SIZE = 3

const isOpen = (item: ComposerStatusItem) => item.todoStatus === 'in_progress' || item.todoStatus === 'pending'

/**
 * Where the short view of a long task list starts: one finished row for context, then the first
 * open task and what follows it. A finished list shows its end.
 */
export function todoWindowStart(items: readonly ComposerStatusItem[], size = TODO_WINDOW_SIZE): number {
  const running = items.findIndex(item => item.todoStatus === 'in_progress')
  const current = running >= 0 ? running : items.findIndex(isOpen)
  const last = Math.max(0, items.length - size)

  return current < 0 ? last : Math.min(last, Math.max(0, current - 1))
}

/** A long task list as a few rows around the current task, so the tray never scrolls on its own. */
export function TodoWindow({
  items,
  renderItem
}: {
  items: readonly ComposerStatusItem[]
  renderItem: (item: ComposerStatusItem) => ReactNode
}) {
  const { t } = useI18n()
  const [showAll, setShowAll] = useState(false)

  if (items.length <= TODO_WINDOW_SIZE) {
    return items.map(renderItem)
  }

  const start = todoWindowStart(items)
  const visible = showAll ? items : items.slice(start, start + TODO_WINDOW_SIZE)

  return (
    <>
      {visible.map(renderItem)}
      <button
        aria-expanded={showAll}
        className="status-todo-more"
        onClick={() => setShowAll(open => !open)}
        type="button"
      >
        {showAll ? t.statusStack.showFewerTodos : t.statusStack.showAllTodos(items.length)}
      </button>
    </>
  )
}
