import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { TodoStatus } from '@/lib/todos'
import type { ComposerStatusItem } from '@/store/composer-status'

import { TODO_WINDOW_SIZE, TodoWindow, todoWindowStart } from './todo-window'

const list = (done: number, total: number, running = true): ComposerStatusItem[] =>
  Array.from({ length: total }, (_, index) => {
    const todoStatus: TodoStatus = index < done ? 'completed' : index === done && running ? 'in_progress' : 'pending'

    return { id: String(index), state: 'done', title: `Task ${index}`, todoStatus, type: 'todo' }
  })

const show = (items: ComposerStatusItem[]) =>
  render(<TodoWindow items={items} renderItem={item => <p key={item.id}>{item.title}</p>} />)

const titles = () => screen.getAllByText(/^Task \d+$/).map(row => row.textContent)

describe('TodoWindow', () => {
  afterEach(cleanup)

  it('shows a short list whole', () => {
    show(list(1, TODO_WINDOW_SIZE))
    expect(titles()).toHaveLength(TODO_WINDOW_SIZE)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows a few rows around the running task and the rest on request', () => {
    show(list(10, 17))
    expect(titles()).toEqual(['Task 9', 'Task 10', 'Task 11'])

    fireEvent.click(screen.getByRole('button', { name: 'Show all 17' }))
    expect(titles()).toHaveLength(17)

    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(titles()).toHaveLength(TODO_WINDOW_SIZE)
  })

  it('stays full at either end of the list', () => {
    expect(todoWindowStart(list(0, 17))).toBe(0)
    expect(todoWindowStart(list(16, 17))).toBe(14)
    expect(todoWindowStart(list(17, 17))).toBe(14)
    expect(todoWindowStart(list(10, 17, false))).toBe(9)
  })
})
