import { describe, expect, it } from 'vitest'

import { responseTurnWorkFoldSignature, type StretchWorkFold } from './response-group'
import { ALL_PARTS, LIVE_STEPS } from './turn-work-fold'

const call = (id: string, done = true) => ({
  args: {},
  toolCallId: id,
  toolName: 'terminal',
  type: 'tool-call',
  ...(done ? { result: 'ok' } : {})
})
const said = (text: string) => ({ text, type: 'text' })
const reply = (id: string, content: unknown[]) => ({ content, id, role: 'assistant' })
const calls = (count: number, prefix = 't') => Array.from({ length: count }, (_, index) => call(`${prefix}${index}`))

function live(messages: { id: string; role: string; content: unknown }[], foldLive = true): StretchWorkFold[] {
  const signature = responseTurnWorkFoldSignature(messages, messages.map(m => m.id), undefined, messages.at(-1)!.id, foldLive)

  return signature ? (JSON.parse(signature) as StretchWorkFold[]) : []
}

describe('a running turn', () => {
  it('keeps every row while it has only a few steps, and always in classic', () => {
    expect(live([reply('a', calls(LIVE_STEPS))])).toEqual([])
    expect(live([reply('a', calls(20))], false)).toEqual([])
  })

  it('shows the last few steps, however many bubbles the turn spans', () => {
    const [one] = live([reply('a', calls(10))])
    expect(one).toMatchObject({ cutoffs: { a: 10 - LIVE_STEPS - 1 }, live: { hidden: 10 - LIVE_STEPS } })

    const [split] = live([reply('a', calls(4, 'a')), reply('b', calls(4, 'b')), reply('c', [said('Now writing')])])
    expect(split).toMatchObject({ cutoffs: { a: ALL_PARTS, b: 0, c: -1 }, live: { hidden: 5 }, startId: 'a' })
  })

  it('never folds a step still waiting for its result', () => {
    const [fold] = live([reply('a', [call('t0'), call('slow', false), ...calls(8, 'later')])])

    expect(fold).toMatchObject({ cutoffs: { a: 0 }, live: { hidden: 1 } })
  })

  it('folds older progress notes with the steps, but never a report, a link or the newest text', () => {
    const report = 'What I found. '.repeat(40)
    const list = 'Two problems:\n- the token\n- the scope'
    const link = 'Approve it at https://example.com/login'
    const parts = [said('Looking.'), call('t0'), said(report), said(list), said(link), ...calls(4, 'a'), said('Nearly there.')]
    const [fold] = live([reply('a', parts)])
    expect(fold!.notes).toEqual({ a: ['Looking.'] })

    // Notes between the steps still in view fold too: two per step would bury them.
    const chatty = [call('t0'), ...calls(3, 'b').flatMap((step, index) => [said(`Doing ${index}.`), step])]
    expect(live([reply('a', chatty)])[0]!.notes).toEqual({ a: ['Doing 0.', 'Doing 1.'] })

    // The newest text stays however many steps follow it: it may be what the agent is asking for.
    expect(live([reply('a', [said('Approve the prompt.'), ...calls(8)])])[0]!.notes).toBeUndefined()
  })

  it('hides a bubble whole when it ends on the last folded step', () => {
    const [fold] = live([reply('a', [said('Looking.'), call('t')]), reply('b', [said('Now this.'), ...calls(3, 'b')])])

    expect(fold).toMatchObject({ cutoffs: { a: ALL_PARTS, b: -1 }, notes: { a: ['Looking.'] } })
  })

  it('leaves the turn before a background delivery folded while the next one runs', () => {
    const delivery = { content: [said('done')], id: 'bg', metadata: { custom: { asyncResult: 'done' } }, role: 'system' }
    const folds = live([reply('a', [call('t'), said('ANSWER')]), delivery, reply('b', calls(5))])

    expect(folds.map(fold => Boolean(fold.live))).toEqual([false, true])
  })
})
