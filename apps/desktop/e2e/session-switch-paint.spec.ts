/**
 * A chat switch must paint its transcript once, where it will stay.
 *
 * The first commit mounts only a few turns (FIRST_PAINT_BUDGET) and the rest
 * backfill over later frames. Revealing the transcript in between shows a
 * half-filled page whose messages then jump as older turns land above them.
 * This records every painted frame of a switch and compares visible ones.
 *
 * Runs at a fractional zoom: Chromium clamps scrollTop to a device pixel there,
 * so the app's own scroll lands a fraction short of the rounded target. Taking
 * that for reader input drops the restore just before the older turns land.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { writeEnvFile, writeMockProviderConfig } from '../../../tests-js/scripts/mock-provider-config'
import { startMockServer } from '../../../tests-js/scripts/mock-server'

import { buildAppEnv, createSandbox, launchDesktop, type MockBackendFixture, waitForAppReady } from './fixtures'
import { RealSessionBuilder } from './real-session-builder'
import { expect, type Page, test } from './test'

const SHORT_TAIL = 'Paint short tail chat'
const LONG_TAIL = 'Paint long tail chat'
const TURNS = 16
const VIEWPORT = '[data-composer-target]:not([data-pane-hidden] *) [data-slot="aui_thread-viewport"]'

interface PaintFrame {
  /** Opacity of the composer card, dimmed while a reader scrolls up. */
  composer: number
  /** A still copy of the outgoing screen covers the pane. */
  held: boolean
  /** Offset of every message on screen, by id. */
  rows: Record<string, number>
  scrollTop: number
  t: number
  visible: boolean
}

// Tall but free of spaces: the mock server streams one space-separated word every 20 ms.
const LONG_REPLY = Array.from({ length: 30 }, (_, i) => `Detail-${i}`).join('\n\n')

let fixture: MockBackendFixture | null = null
const sessionIds: Record<string, string> = {}
/** Per visit of each chat, the moments its pane showed neither the old chat nor the new one. */
const blankFrames: Record<string, number[][]> = {}

test.beforeAll(async () => {
  test.setTimeout(300_000)
  const mock = await startMockServer({
    replyForPrompt: prompt => (prompt.includes(LONG_TAIL) ? LONG_REPLY : 'Short-reply')
  })
  const sandbox = createSandbox('switch-paint')
  writeMockProviderConfig(sandbox.hermesHome, mock.url)
  writeEnvFile(sandbox.hermesHome)
  writeFileSync(path.join(sandbox.userDataDir, 'zoom-state.json'), JSON.stringify({ zoomLevel: -0.7 }))

  const builder = await RealSessionBuilder.start(sandbox.hermesHome)

  try {
    for (const title of [SHORT_TAIL, LONG_TAIL]) {
      const turns = Array.from({ length: TURNS }, (_, i) => `${title} turn ${i}`)
      sessionIds[title] = (await builder.createSession({ title, turns })).sessionId
    }
  } finally {
    await builder.close()
  }

  const { app, page } = await launchDesktop(buildAppEnv(sandbox))
  fixture = {
    app,
    mock,
    mockUrl: mock.url,
    page,
    sandbox,
    cleanup: async () => {
      await app.close().catch(() => undefined)
      await mock.close()
      sandbox.cleanup()
    }
  }
  await waitForAppReady(fixture, 120_000)
})

test.afterAll(async () => {
  await fixture?.cleanup()
  fixture = null
})

async function openChat(page: Page, title: string): Promise<PaintFrame[]> {
  await page.evaluate(
    ([selector, expected]: [string, string]) => {
      const frames: PaintFrame[] = []
      const started = performance.now()
      const blank: number[] = []
      Object.assign(window, { __BLANK_FRAMES__: blank, __PAINT_FRAMES__: frames })

      const sample = () => {
        const viewport = document.querySelector<HTMLElement>(selector)
        const held = Boolean(viewport?.parentElement?.querySelector('[data-held-screen]'))
        const shown = Boolean(viewport?.querySelector('[data-message-id]')) && getComputedStyle(viewport!).opacity !== '0'

        if (!held && !shown) {
          blank.push(Math.round(performance.now() - started))
        }

        if (viewport?.textContent?.includes(expected)) {
          const top = viewport.getBoundingClientRect().top
          const rows: Record<string, number> = {}

          for (const el of viewport.querySelectorAll<HTMLElement>('[data-message-id]')) {
            const box = el.getBoundingClientRect()

            if (box.bottom > top && box.top < top + viewport.clientHeight) {
              rows[el.dataset.messageId!] = Math.round(box.top - top)
            }
          }

          const surface = viewport.closest('[data-chat-surface]')
          const card = surface?.querySelector('[data-slot="composer-fade"]')

          frames.push({
            composer: card ? Number(getComputedStyle(card).opacity) : 1,
            held,
            rows,
            scrollTop: viewport.scrollTop,
            t: Math.round(performance.now() - started),
            visible: getComputedStyle(viewport).opacity !== '0'
          })
        }

        if (performance.now() - started < 2500) {
          // After this frame's layout effects and observers, i.e. what it paints.
          requestAnimationFrame(() => {
            const channel = new MessageChannel()
            channel.port1.onmessage = sample
            channel.port2.postMessage(null)
          })
        }
      }

      sample()
    },
    [VIEWPORT, `${title} turn`] as [string, string]
  )

  await page.evaluate(id => void (window.location.hash = `#/${encodeURIComponent(id)}`), sessionIds[title])
  await page.waitForTimeout(2800)

  const blank = await page.evaluate(() => (window as unknown as { __BLANK_FRAMES__: number[] }).__BLANK_FRAMES__)
  blankFrames[title] = [...(blankFrames[title] ?? []), blank]

  return page.evaluate(() => (window as unknown as { __PAINT_FRAMES__: PaintFrame[] }).__PAINT_FRAMES__)
}

/** Largest move of any message between consecutive frames the user could see. */
function visibleShift(frames: readonly PaintFrame[]): number {
  const seen = frames.filter(frame => frame.visible)

  return seen.slice(1).reduce((worst, frame, i) => {
    const before = seen[i].rows
    const moves = Object.entries(frame.rows).map(([id, y]) => (id in before ? Math.abs(y - before[id]) : 0))
    const replaced = Object.keys(before).some(id => !(id in frame.rows))

    return replaced ? Infinity : Math.max(worst, ...moves)
  }, 0)
}

const summary = (frames: readonly PaintFrame[]): string =>
  frames
    .filter((f, i) => {
      const p = frames[i - 1]

      return !p || p.visible !== f.visible || p.composer !== f.composer || p.scrollTop !== f.scrollTop || Object.keys(p.rows).length !== Object.keys(f.rows).length
    })
    .map(f => `${f.t}ms ${f.visible ? 'shown' : 'hidden'} rows=${Object.keys(f.rows).length} top=${Math.round(f.scrollTop)} composer=${f.composer.toFixed(2)}`)
    .join('\n')

test('switching chats never moves a message after it is shown', async () => {
  const { page } = fixture!

  await openChat(page, LONG_TAIL)

  const short = await openChat(page, SHORT_TAIL)
  console.log(`short, at bottom\n${summary(short)}`)

  // Leave the long chat mid-history, so its return restores a reading position
  // deeper than the first commit can reach.
  const long = await openChat(page, LONG_TAIL)
  console.log(`long, at bottom\n${summary(long)}`)
  await page.locator(VIEWPORT).hover()

  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, -700)
    await page.waitForTimeout(60)
  }

  await page.waitForTimeout(600)
  const shortAgain = await openChat(page, SHORT_TAIL)
  console.log(`short again\n${summary(shortAgain)}`)
  const restored = await openChat(page, LONG_TAIL)
  console.log(`long, reading position\n${summary(restored)}`)

  for (const [name, frames] of Object.entries({ short, long, shortAgain, restored })) {
    expect(frames.some(frame => frame.visible), `${name}: transcript was shown`).toBe(true)
    expect.soft(frames.some(frame => frame.held && frame.visible), `${name}: two chats over each other`).toBe(false)
    expect.soft(visibleShift(frames), `${name}\n${summary(frames)}`).toBeLessThanOrEqual(2)
    expect.soft(Math.min(...frames.map(frame => frame.composer)), `${name}: composer stayed lit\n${summary(frames)}`).toBe(1)
  }

  // The first visit opens from the start screen, which has no transcript to keep.
  const switches = [...blankFrames[SHORT_TAIL], ...blankFrames[LONG_TAIL].slice(1)]
  expect.soft(switches, 'an empty pane between two chats').toEqual(switches.map(() => []))
})
