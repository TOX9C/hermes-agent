import './grokbot-avatar-studio.css'

import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { notifyError } from '@/store/notifications'

import { BibleStrongAvatar } from './bible-strong-avatar'
import { BIBLE_STRONG_CHARACTERS } from './bible-strong-characters'
import {
  defaultGrokbotFor,
  exportAvatarPngDataUrl,
  GROKBOT_COLORS,
  type GrokbotAvatarConfig,
  type GrokbotMood,
  randomGrokbotConfig
} from './grokbot-avatar-model'

export interface GrokbotAvatarStudioProps {
  /** The agent's saved pick; without one the studio starts from the face it shows by default. */
  value: GrokbotAvatarConfig | null
  /** Agent profile name (default face, animation seed and exported filename). */
  profile: string
  /** Whether this agent currently shows an animated character (not artwork or a photo). */
  active: boolean
  onChange: (next: GrokbotAvatarConfig) => void
  /** Give every agent without a photo its own character. */
  onApplyAll?: () => Promise<void> | void
}

/** Pick an agent's animated character and its colour. The preview is the avatar the rest of the app
 *  draws, so what is picked here is what the sidebar, tabs and chat show. */
export function GrokbotAvatarStudio({ active, onApplyAll, onChange, profile, value }: GrokbotAvatarStudioProps) {
  const fallback = defaultGrokbotFor(profile)
  // A pick saved by an older build names no character: it is showing the default face.
  const current = value?.character ? value : { ...fallback, ...(value ?? {}), character: fallback.character, color: fallback.color }
  const [previewMood, setPreviewMood] = useState<GrokbotMood>('idle')
  const [exporting, setExporting] = useState(false)
  const [applyingAll, setApplyingAll] = useState(false)
  const characters = useRef<HTMLDivElement>(null)

  const commit = (patch: Partial<GrokbotAvatarConfig>) => onChange({ ...current, ...patch })

  const handleExportPng = async () => {
    // The picked character's thumbnail is a still SVG; the preview may be a moving canvas.
    const still = characters.current?.querySelector<SVGSVGElement>('[aria-pressed="true"] svg[role="img"]')

    if (exporting || !still) {
      return
    }

    setExporting(true)

    try {
      const link = document.createElement('a')
      link.download = `${(profile || 'agent').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}-${current.character}.png`
      link.href = await exportAvatarPngDataUrl(still)
      link.click()
    } catch (error) {
      notifyError(error, 'Could not save the avatar')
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
        <div className="grokbot-studio-preview">
          <BibleStrongAvatar
            ariaLabel={`Preview of ${profile}`}
            characterId={current.character}
            color={current.color}
            lifecycle={previewMood}
            profile={profile}
            size={84}
          />
        </div>

        <div className="grokbot-studio-stage-meta">
          <div className="grokbot-studio-stage-header">
            <span className="grokbot-studio-badge">{active ? 'Current avatar' : 'Preview'}</span>
            <div aria-label="Animation preview state" className="grokbot-studio-mood-toggle" role="group">
              {(['idle', 'working'] as const).map(mood => (
                <button
                  aria-pressed={previewMood === mood}
                  className="grokbot-studio-mood-btn"
                  key={mood}
                  onClick={() => setPreviewMood(mood)}
                  type="button"
                >
                  {mood === 'idle' ? 'Idle' : 'Working'}
                </button>
              ))}
            </div>
          </div>

          <p className="grokbot-studio-hint">Agents rest while idle, react on hover, and move while they work.</p>

          <div className="grokbot-studio-stage-actions">
            <Button onClick={() => onChange(randomGrokbotConfig(current))} size="sm" type="button" variant="secondary">
              <Codicon aria-hidden name="refresh" />
              Randomize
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
        <span className="grokbot-studio-label">Character</span>
        <div aria-label="Character" className="grokbot-studio-shapes" ref={characters} role="group">
          {BIBLE_STRONG_CHARACTERS.map(character => (
            <button
              aria-label={character.label}
              aria-pressed={current.character === character.id}
              className="grokbot-studio-shape-btn"
              key={character.id}
              // A character comes in its own colour; the swatches below change it.
              onClick={() => commit({ character: character.id, color: character.color })}
              type="button"
            >
              <span aria-hidden className="grokbot-studio-shape-thumb">
                <BibleStrongAvatar
                  characterId={character.id}
                  color={current.character === character.id ? current.color : character.color}
                  profile={profile}
                  size={34}
                  still
                />
              </span>
              <span className="grokbot-studio-shape-name">{character.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grokbot-studio-section">
        <span className="grokbot-studio-label">Color</span>
        <div aria-label="Color" className="grokbot-studio-colors" role="group">
          {GROKBOT_COLORS.map(swatch => (
            <button
              aria-label={swatch.label}
              aria-pressed={current.color.toLowerCase() === swatch.hex}
              className="grokbot-studio-color-btn"
              key={swatch.id}
              onClick={() => commit({ color: swatch.hex })}
              style={{ ['--grokbot-swatch' as string]: swatch.hex }}
              type="button"
            />
          ))}
        </div>
      </div>

      {onApplyAll ? (
        <div className="grokbot-studio-footer">
          <span className="grokbot-studio-footer-copy">Give every agent without a photo its own character.</span>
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
