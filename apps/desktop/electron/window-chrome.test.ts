import assert from 'node:assert/strict'

import { test } from 'vitest'

import {
  CLASSIC_TITLEBAR_HEIGHT,
  PORTAL_TITLEBAR_HEIGHT,
  portalShellPreferred,
  SHELL_CHOICE_KEY,
  windowButtonPosition,
  windowTitlebarHeight
} from './window-chrome'

test('the redesign is on until the user rolls it back, and stays off when the release kill switch is false', () => {
  assert.equal(portalShellPreferred(null), true)
  assert.equal(portalShellPreferred({}), true)
  assert.equal(portalShellPreferred({ [SHELL_CHOICE_KEY]: 'true' }), true)
  assert.equal(portalShellPreferred({ [SHELL_CHOICE_KEY]: 'false' }), false)
  assert.equal(portalShellPreferred(null, false), false)
  assert.equal(portalShellPreferred({ [SHELL_CHOICE_KEY]: 'true' }, false), false)
})
test('shell windows follow the shell; the popped-out Browser stays classic', () => {
  assert.equal(windowTitlebarHeight({ kind: 'chat', portal: true }), PORTAL_TITLEBAR_HEIGHT)
  assert.equal(windowTitlebarHeight({ kind: 'chat', portal: false }), CLASSIC_TITLEBAR_HEIGHT)
  assert.equal(windowTitlebarHeight({ kind: 'browser', portal: true }), CLASSIC_TITLEBAR_HEIGHT)
})

test('traffic lights sit centred in whichever band the window draws', () => {
  for (const height of [CLASSIC_TITLEBAR_HEIGHT, PORTAL_TITLEBAR_HEIGHT]) {
    const { y } = windowButtonPosition(height)

    assert.ok(Math.abs(y + 7 - height / 2) <= 0.5)
  }

  assert.deepEqual(windowButtonPosition(CLASSIC_TITLEBAR_HEIGHT), { x: 12, y: 10 })
  assert.deepEqual(windowButtonPosition(PORTAL_TITLEBAR_HEIGHT), { x: 11, y: 15 })
})

test('the portal band is the 44px titlebar, and the lights share its centre line with the toggle/back/forward/tabs row', () => {
  assert.equal(PORTAL_TITLEBAR_HEIGHT, 44)
  // 14px cluster at y = 15 spans 15..29: centre 22, the 44px row's centre.
  assert.equal(windowButtonPosition(PORTAL_TITLEBAR_HEIGHT).y + 14 / 2, 44 / 2)
})

test('page zoom scales the CSS band, so the lights follow its centre line in window DIPs', () => {
  // Zoom level 0.8 (≈115.7%): the 44 CSS px band is ≈50.9 DIPs tall, centre ≈25.5.
  const zoom = 1.2 ** 0.8
  const { y } = windowButtonPosition(PORTAL_TITLEBAR_HEIGHT, zoom)

  assert.equal(y, 18)
  assert.ok(Math.abs(y + 7 - (PORTAL_TITLEBAR_HEIGHT / 2) * zoom) <= 0.5)
  assert.deepEqual(windowButtonPosition(PORTAL_TITLEBAR_HEIGHT, Number.NaN), windowButtonPosition(PORTAL_TITLEBAR_HEIGHT))
  assert.deepEqual(windowButtonPosition(PORTAL_TITLEBAR_HEIGHT, 0), windowButtonPosition(PORTAL_TITLEBAR_HEIGHT))
})
