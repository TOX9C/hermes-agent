import './grokbot-avatar-studio.css'

import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'

import { GrokbotAvatar } from './grokbot-avatar'
import {
  defaultGrokbotFor,
  exportGrokbotPngDataUrl,
  GROKBOT_COLORS,
  GROKBOT_EXPRESSIONS,
  GROKBOT_SHAPES,
  type GrokbotAvatarConfig,
  type GrokbotMood,
  randomGrokbotConfig
} from './grokbot-avatar-model'

export interface GrokbotAvatarStudioProps {
  /** Active Grokbot config (falls back to a curated preset for `profile` when null). */
  value: GrokbotAvatarConfig | null
  /** Agent profile name (used for default preset, animation phase, and exported filename). */
  profile: string
  /** Whether this agent is currently using a Grokbot avatar (vs cyanotype orb or photo). */
  active: boolean
  /** Save updated Grokbot config to the agent. */
  onChange: (next: GrokbotAvatarConfig) => void
  /** Optional one-click action to apply curated Grokbot avatars across all agents without custom photos. */
  onApplyAll?: () => Promise<void> | void
}

/** Interactive Grokbot avatar creator: live animated preview (click to poke), Idle/Working preview,
 *  12 silhouettes, 8 cut-out eye expressions, 12 vibrant colors, 2.5D glow toggle, Randomize, and PNG export. */
export function GrokbotAvatarStudio({ active, onApplyAll, onChange, profile, value }: GrokbotAvatarStudioProps) {
  const current = value ?? defaultGrokbotFor(profile)
  const [previewMood, setPreviewMood] = useState<GrokbotMood>('idle')
  const [pokeToken, setPokeToken] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [applyingAll, setApplyingAll] = useState(false)

  const commit = (patch: Partial<GrokbotAvatarConfig>) => {
    onChange({
      ...current,
      ...patch
    })
  }

  const handleExportPng = async () => {
    if (exporting) {
      return
    }

    setExporting(true)

    try {
      const dataUrl = await exportGrokbotPngDataUrl(current, 512)
      const link = document.createElement('a')
      const slug = (profile || 'agent').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()
      link.download = `${slug}-${current.shape}-${current.expression}.png`
      link.href = dataUrl
      link.click()
    } finally {
      setExporting(false)
    }
  }

  const handleApplyAll = async () => {
    if (!onApplyAll || applyingAll) {
      return
    }

    setApplyingAll(true)

    try {
      await onApplyAll()
    } finally {
      setApplyingAll(false)
    }
  }

  return (
    <div className="grokbot-studio" data-slot="grokbot-avatar-studio">
      <div className="grokbot-studio-stage">
        <button
          aria-label="Poke avatar preview"
          className="grokbot-studio-preview-btn"
          onClick={() => {
            setPokeToken(n => n + 1)

            if (!active) {
              onChange(current)
            }
          }}
          title="Click to poke"
          type="button"
        >
          <GrokbotAvatar
            className="grokbot-studio-preview-svg"
            config={current}
            mood={previewMood}
            pokeToken={pokeToken}
            seed={profile}
            size={84}
          />
        </button>

        <div className="grokbot-studio-stage-meta">
          <div className="grokbot-studio-stage-header">
            <span className="grokbot-studio-badge">{active ? 'Active bot avatar' : 'Preview'}</span>
            <div aria-label="Animation preview state" className="grokbot-studio-mood-toggle" role="group">
              <button
                aria-pressed={previewMood === 'idle'}
                className="grokbot-studio-mood-btn"
                onClick={() => setPreviewMood('idle')}
                type="button"
              >
                Idle
              </button>
              <button
                aria-pressed={previewMood === 'working'}
                className="grokbot-studio-mood-btn"
                onClick={() => setPreviewMood('working')}
                type="button"
              >
                Working
              </button>
            </div>
          </div>

          <p className="grokbot-studio-hint">Click the bot to poke it. Pick a shape, expression, and color below.</p>

          <div className="grokbot-studio-stage-actions">
            {!active ? (
              <Button onClick={() => onChange(current)} size="sm" type="button" variant="default">
                Use bot avatar
              </Button>
            ) : null}
            <Button
              aria-label="Randomize bot avatar"
              onClick={() => {
                setPokeToken(n => n + 1)
                onChange(randomGrokbotConfig(current))
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              <Codicon aria-hidden name="sparkle" />
              Randomize
            </Button>
            <Button
              onClick={() => commit({ glow: current.glow === false })}
              size="sm"
              type="button"
              variant="secondary"
            >
              Glow {current.glow !== false ? 'On' : 'Off'}
            </Button>
            <Button
              disabled={exporting}
              onClick={() => void handleExportPng()}
              size="sm"
              type="button"
              variant="secondary"
            >
              <Codicon aria-hidden name="cloud-download" />
              {exporting ? 'Saving…' : 'Save PNG'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grokbot-studio-section">
        <span className="grokbot-studio-label">Color</span>
        <div aria-label="Bot color" className="grokbot-studio-colors" role="group">
          {GROKBOT_COLORS.map(swatch => (
            <button
              aria-label={swatch.label}
              aria-pressed={current.color.toLowerCase() === swatch.hex.toLowerCase()}
              className="grokbot-studio-color-btn"
              key={swatch.id}
              onClick={() => commit({ color: swatch.hex })}
              style={{ ['--grokbot-swatch' as string]: swatch.hex }}
              title={swatch.label}
              type="button"
            />
          ))}
        </div>
      </div>

      <div className="grokbot-studio-section">
        <span className="grokbot-studio-label">Shape</span>
        <div aria-label="Bot shape" className="grokbot-studio-shapes" role="group">
          {GROKBOT_SHAPES.map(shape => (
            <button
              aria-label={shape.label}
              aria-pressed={current.shape === shape.id}
              className="grokbot-studio-shape-btn"
              key={shape.id}
              onClick={() => {
                setPokeToken(n => n + 1)
                commit({ shape: shape.id })
              }}
              type="button"
            >
              <GrokbotAvatar
                animated={false}
                className="grokbot-studio-shape-thumb"
                config={{ ...current, shape: shape.id }}
                size={34}
              />
              <span className="grokbot-studio-shape-name">{shape.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grokbot-studio-section">
        <span className="grokbot-studio-label">Expression</span>
        <div aria-label="Bot expression" className="grokbot-studio-expressions" role="group">
          {GROKBOT_EXPRESSIONS.map(expr => (
            <button
              aria-pressed={current.expression === expr.id}
              className="grokbot-studio-expr-btn"
              key={expr.id}
              onClick={() => commit({ expression: expr.id })}
              type="button"
            >
              {expr.label}
            </button>
          ))}
        </div>
      </div>

      {onApplyAll ? (
        <div className="grokbot-studio-footer">
          <span className="grokbot-studio-footer-copy">
            Give every agent without a custom photo its own animated bot avatar.
          </span>
          <Button
            disabled={applyingAll}
            onClick={() => void handleApplyAll()}
            size="sm"
            type="button"
            variant="secondary"
          >
            {applyingAll ? 'Applying…' : 'Apply to all agents'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
