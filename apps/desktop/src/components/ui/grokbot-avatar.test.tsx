// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentOrb } from '@/components/ui/agent-orb'
import {
  computeGrokbotFrame,
  defaultGrokbotFor,
  eyeShapePath,
  formatGrokbotShape,
  GROKBOT_COLORS,
  GROKBOT_EXPRESSIONS,
  GROKBOT_SHAPES,
  parseGrokbotShape,
  renderGrokbotSvgString
} from '@/components/ui/grokbot-avatar-model'
import { GrokbotAvatarStudio } from '@/components/ui/grokbot-avatar-studio'
import {
  $portalAgentAvatars,
  $portalAgentPhotos,
  resolvePortalAgentAvatar,
  setPortalAgentAvatar
} from '@/store/portal-agent-avatar'
import { $profileColors } from '@/store/profile'

beforeEach(() => {
  window.localStorage.clear()
  $portalAgentAvatars.set({})
  $portalAgentPhotos.set({})
  $profileColors.set({})
})

afterEach(() => {
  cleanup()
})

describe('Grokbot animated avatar engine', () => {
  it('round-trips grokbot shape tokens cleanly', () => {
    const token = formatGrokbotShape({ shape: 'drop', expression: 'curious', color: '#ef4444', glow: true })
    expect(token).toBe('grokbot:drop:curious:ef4444')
    expect(parseGrokbotShape(token)).toEqual({
      shape: 'drop',
      expression: 'curious',
      color: '#ef4444',
      glow: true
    })

    const flat = formatGrokbotShape({ shape: 'cloud', expression: 'happy', color: '#ff6700', glow: false })
    expect(flat).toBe('grokbot:cloud:happy:ff6700:flat')
    expect(parseGrokbotShape(flat)).toEqual({
      shape: 'cloud',
      expression: 'happy',
      color: '#ff6700',
      glow: false
    })

    expect(parseGrokbotShape('orb:30')).toBeNull()
    expect(parseGrokbotShape('grokbot:invalid:calm:ef4444')).toBeNull()
  })

  it('produces valid sphere-projected frames and cut-out SVG across all shapes and expressions', () => {
    for (const shape of GROKBOT_SHAPES) {
      for (const expression of GROKBOT_EXPRESSIONS) {
        const idle = computeGrokbotFrame(shape.id, expression.id, 'idle', 2.4, 0.5)
        const working = computeGrokbotFrame(shape.id, expression.id, 'working', 1.1, 0.2)

        expect(eyeShapePath(idle.leftEye, idle.activeExpression, 'left')).toContain('M ')
        expect(eyeShapePath(idle.rightEye, idle.activeExpression, 'right')).toContain('M ')
        expect(eyeShapePath(working.leftEye, working.activeExpression, 'left')).toContain('M ')
        expect(working.leftEye.rx).toBeGreaterThan(0)
        expect(working.rightEye.ry).toBeGreaterThan(0)
      }
    }

    const svg = renderGrokbotSvgString({ shape: 'drop', expression: 'calm', color: '#ef4444', glow: true }, 256)
    expect(svg).toContain('mask="url(#gb-eye-mask)"')
    expect(svg).toContain('#ef4444')
  })

  it('assigns curated named presets and deterministic defaults for arbitrary agents', () => {
    expect(defaultGrokbotFor('yolk')).toMatchObject({ shape: 'drop', color: '#ef4444' })
    expect(defaultGrokbotFor('poteto')).toMatchObject({ shape: 'cloud', color: '#ff6700' })

    const first = defaultGrokbotFor('custom-agent-xyz')
    const second = defaultGrokbotFor('custom-agent-xyz')
    expect(first).toEqual(second)
  })

  it('renders animated Grokbot SVG through AgentOrb and lets custom photos still win', () => {
    setPortalAgentAvatar('yolk', {
      grokbot: { shape: 'drop', expression: 'curious', color: '#ef4444', glow: true }
    })

    const resolved = resolvePortalAgentAvatar('yolk', $portalAgentAvatars.get(), $profileColors.get())
    expect(resolved.grokbot).toEqual({ shape: 'drop', expression: 'curious', color: '#ef4444', glow: true })

    const { container, rerender } = render(<AgentOrb mood="working" profile="yolk" size={44} />)
    const orb = container.querySelector('[data-slot="agent-orb"]')
    expect(orb?.getAttribute('data-grokbot')).toBe('true')
    const svg = container.querySelector('[data-slot="grokbot-avatar"]')
    expect(svg?.getAttribute('data-grokbot-shape')).toBe('drop')
    expect(svg?.getAttribute('data-grokbot-mood')).toBe('working')

    // Uploaded custom photo still overrides Grokbot silhouette cleanly
    const photo = 'data:image/png;base64,custom-photo'
    rerender(<AgentOrb image={photo} profile="yolk" size={44} />)
    expect(container.querySelector('[data-slot="grokbot-avatar"]')).toBeNull()
    expect(container.querySelector('.portal-agent-orb-photo')?.getAttribute('src')).toBe(photo)
  })

  it('GrokbotAvatarStudio allows picking shapes, expressions, colors, and preview moods', () => {
    const onChange = vi.fn()
    const onApplyAll = vi.fn()

    render(
      <GrokbotAvatarStudio
        active
        onApplyAll={onApplyAll}
        onChange={onChange}
        profile="poteto"
        value={{ shape: 'cloud', expression: 'happy', color: '#ff6700', glow: true }}
      />
    )

    expect(screen.getByRole('group', { name: 'Bot shape' }).querySelectorAll('button')).toHaveLength(
      GROKBOT_SHAPES.length
    )
    expect(screen.getByRole('group', { name: 'Bot color' }).querySelectorAll('button')).toHaveLength(
      GROKBOT_COLORS.length
    )
    expect(screen.getByRole('group', { name: 'Bot expression' }).querySelectorAll('button')).toHaveLength(
      GROKBOT_EXPRESSIONS.length
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cat' }))
    expect(onChange).toHaveBeenCalledWith({ shape: 'cat', expression: 'happy', color: '#ff6700', glow: true })

    fireEvent.click(screen.getByRole('button', { name: 'Playful' }))
    expect(onChange).toHaveBeenCalledWith({ shape: 'cloud', expression: 'playful', color: '#ff6700', glow: true })

    fireEvent.click(screen.getByRole('button', { name: 'Emerald' }))
    expect(onChange).toHaveBeenCalledWith({ shape: 'cloud', expression: 'happy', color: '#09c97b', glow: true })

    fireEvent.click(screen.getByRole('button', { name: 'Working' }))
    expect(screen.getByRole('button', { name: 'Working' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Apply to all agents' }))
    expect(onApplyAll).toHaveBeenCalledTimes(1)
  })
})
