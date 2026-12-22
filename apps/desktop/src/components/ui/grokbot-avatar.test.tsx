// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentOrb } from '@/components/ui/agent-orb'
import { BIBLE_STRONG_CHARACTERS } from '@/components/ui/bible-strong-characters'
import {
  defaultGrokbotFor,
  formatGrokbotShape,
  GROKBOT_COLORS,
  parseGrokbotShape,
  randomGrokbotConfig
} from '@/components/ui/grokbot-avatar-model'
import { GrokbotAvatarStudio } from '@/components/ui/grokbot-avatar-studio'
import { $portalAgentAvatars, $portalAgentPhotos, setPortalAgentAvatar } from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

const shown = (container: HTMLElement) =>
  container.querySelector('[data-slot="bible-strong-avatar"]')?.getAttribute('data-character-id')

beforeEach(() => {
  window.localStorage.clear()
  $portalAgentAvatars.set({})
  $portalAgentPhotos.set({})
  $profileColors.set({})
})

afterEach(cleanup)

describe('avatar token', () => {
  it('round-trips every character and colour', () => {
    for (const { id: character } of BIBLE_STRONG_CHARACTERS) {
      for (const { hex: color } of GROKBOT_COLORS) {
        for (const glow of [true, false]) {
          const config = { character, color, expression: 'calm', glow, shape: 'drop' } as const

          expect(parseGrokbotShape(formatGrokbotShape(config))).toEqual(config)
        }
      }
    }
  })

  it('still reads a token an older build saved, and refuses what is not one', () => {
    expect(parseGrokbotShape('grokbot:cloud:happy:ff6700:flat')).toEqual({
      color: '#ff6700',
      expression: 'happy',
      glow: false,
      shape: 'cloud'
    })
    expect(parseGrokbotShape('orb:30')).toBeNull()
    expect(parseGrokbotShape('grokbot:invalid:calm:ef4444')).toBeNull()
  })

  it('randomizes to a different character and colour', () => {
    const before = defaultGrokbotFor('poteto')
    const after = randomGrokbotConfig(before)

    expect(after.character).not.toBe(before.character)
    expect(after.color).not.toBe(before.color)
  })
})

describe('GrokbotAvatarStudio', () => {
  function open(profile: string) {
    const onChange = vi.fn()
    const view = render(<GrokbotAvatarStudio active onChange={onChange} profile={profile} value={null} />)

    return { onChange, view }
  }

  it('opens on the face the agent already has', () => {
    const { container } = render(<AgentOrb profile="poteto" size={44} />)
    const current = shown(container)
    cleanup()

    open('poteto')
    const pressed = within(screen.getByRole('group', { name: 'Character' })).getByRole('button', { pressed: true })

    expect(shown(pressed)).toBe(current)
  })

  it('makes a picked character and colour the face the rest of the app draws', () => {
    const { onChange } = open('poteto')

    fireEvent.click(screen.getByRole('button', { name: 'Nova' }))
    fireEvent.click(screen.getByRole('button', { name: 'Violet' }))
    expect(onChange).toHaveBeenCalledTimes(2)

    const [[picked]] = onChange.mock.calls
    cleanup()
    setPortalAgentAvatar('poteto', { grokbot: picked })

    expect(shown(render(<AgentOrb profile="poteto" size={44} />).container)).toBe('nova')
  })

  it('lets an uploaded photo win over the character', () => {
    setPortalAgentAvatar('poteto', { grokbot: defaultGrokbotFor('poteto') })
    const photo = 'data:image/png;base64,custom-photo'
    const { container } = render(<AgentOrb image={photo} profile="poteto" size={44} />)

    expect(shown(container)).toBeUndefined()
    expect(container.querySelector('.portal-agent-orb-photo')?.getAttribute('src')).toBe(photo)
  })
})
