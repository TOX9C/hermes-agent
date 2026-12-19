import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { Codicon } from '@/components/ui/codicon'
import { PixelIcon } from '@/components/ui/pixel-icon'
import { ToolIcon } from '@/components/ui/tool-icon'
import { Bookmark, BookmarkFilled, Plus, Square, Zap, ZapFilled } from '@/lib/icons'
import { $shellChoice } from '@/store/shell-variant'

import { CODICON_PIXEL } from './pixel-icons'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every codicon the font defines, read from the installed stylesheet. */
function codiconVocabulary(): Set<string> {
  const css = readFileSync(createRequire(import.meta.url).resolve('@vscode/codicons/dist/codicon.css'), 'utf8')

  return new Set([...css.matchAll(/^\.codicon-([a-z0-9-]+):before/gm)].map(match => match[1]))
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) {
      return sourceFiles(path)
    }

    // The mapping modules name pixel glyphs, not codicons.
    return /\.(tsx?|css)$/.test(entry) && !/\.test\.|^pixel-icon/.test(entry) ? [path] : []
  })
}

/** Codicon names the app renders: `name=`/`icon:` literals, `codiconIcon()`, `codicon-*` classes
 *  and the language/file-type table. Derived from the source, so a new icon cannot ship unmapped. */
function codiconsInUse(): Map<string, string> {
  const vocabulary = codiconVocabulary()
  const used = new Map<string, string>()

  const patterns = [
    /(?:name|icon|codicon|iconName)\s*[:=]\s*\{?\s*['"]([a-z0-9-]+)['"]/g,
    /codiconIcon\(\s*['"]([a-z0-9-]+)['"]/g,
    /iconFor\(\s*['"]([a-z0-9-]+)['"]/g,
    /codicon-([a-z0-9-]+)/g,
    /name=\{[^}]*\?\s*['"]([a-z0-9-]+)['"]\s*:\s*['"]([a-z0-9-]+)['"]/g
  ]

  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8')
    const table = file.endsWith('markdown-code.ts') ? [/:\s*'([a-z0-9-]+)'/g] : []

    for (const pattern of [...patterns, ...table]) {
      for (const match of text.matchAll(pattern)) {
        for (const name of match.slice(1)) {
          if (name && vocabulary.has(name) && !used.has(name)) {
            used.set(name, file.slice(SRC.length + 1))
          }
        }
      }
    }
  }

  return used
}

afterEach(() => {
  cleanup()
  $shellChoice.set(null)
})

describe('pixel icon mapping', () => {
  it('maps every codicon the app renders (or keeps its classic glyph on purpose)', () => {
    const unmapped = [...codiconsInUse()].filter(([name]) => !(name in CODICON_PIXEL))

    expect(unmapped.map(([name, file]) => `${name} (${file})`)).toEqual([])
  })
})

describe('shell-aware icons', () => {
  it('renders direct legacy glyphs as smooth vectors', () => {
    const { container } = render(<PixelIcon name="search" />)
    const svg = container.querySelector('svg')

    expect(svg?.dataset.iconSet).toBe('vector')
    expect(svg?.dataset.vectorIcon).toBe('search')
    expect(svg?.classList.contains('tabler-icon')).toBe(true)
  })

  it('uses the smooth vector glyph in the portal shell, flipping live', () => {
    $shellChoice.set(false)
    const { container } = render(<Codicon name="settings-gear" />)

    expect(container.querySelector('i.codicon.codicon-settings-gear')).not.toBeNull()
    expect(container.querySelector('svg')).toBeNull()

    act(() => $shellChoice.set(true))

    const svg = container.querySelector('svg')

    expect(container.querySelector('i')).toBeNull()
    expect(svg?.dataset.iconSet).toBe('vector')
    expect(svg?.dataset.vectorIcon).toBe('settings-cog')
    expect(svg?.classList.contains('codicon-settings-gear')).toBe(true)
  })

  it('keeps the classic glyph for deliberate brand/language marks in portal', () => {
    $shellChoice.set(true)
    const { container } = render(<Codicon name="python" />)

    expect(container.querySelector('i.codicon-python')).not.toBeNull()
  })

  it('keeps distinct vector glyphs for filled and outline stars', () => {
    $shellChoice.set(true)
    const { container } = render(
      <>
        <Codicon name="star-full" />
        <Codicon name="star-empty" />
      </>
    )

    const [filled, outline] = container.querySelectorAll('svg')

    expect(filled.dataset.iconSet).toBe('vector')
    expect(filled.dataset.vectorIcon).toBe('star-filled')
    expect(outline.dataset.vectorIcon).toBe('star')
    expect(filled.innerHTML).not.toBe(outline.innerHTML)
  })

  it('uses a vector stop control', () => {
    $shellChoice.set(true)

    // `Square` is the composer's stop glyph: in portal it maps to the pixel `stop-solid`.
    const { container } = render(<Square />)
    const svg = container.querySelector('svg')

    expect(svg?.classList.contains('tabler-icon')).toBe(true)
  })

  it('keeps distinct vector glyphs for filled and outline bookmark and zap states', () => {
    $shellChoice.set(true)
    const { container } = render(
      <>
        <BookmarkFilled />
        <Bookmark />
        <ZapFilled />
        <Zap />
      </>
    )

    const [bookmarkFilled, bookmark, zapFilled, zap] = container.querySelectorAll('svg')

    expect(bookmarkFilled.classList.contains('tabler-icon')).toBe(true)
    expect(bookmark.classList.contains('tabler-icon')).toBe(true)
    expect(zapFilled.classList.contains('tabler-icon')).toBe(true)
    expect(zap.classList.contains('tabler-icon')).toBe(true)

    // Different geometry, not merely a different class: the filled twins are solid.
    expect(bookmarkFilled.innerHTML).not.toBe(bookmark.innerHTML)
    expect(zapFilled.innerHTML).not.toBe(zap.innerHTML)
    expect(bookmarkFilled.querySelector('path')?.getAttribute('d')).not.toBe(
      bookmark.querySelector('path')?.getAttribute('d')
    )
    expect(zapFilled.querySelector('path')?.getAttribute('d')).not.toBe(zap.querySelector('path')?.getAttribute('d'))
  })

  it('keeps Tabler aliases vector-based in every shell and carries size through', () => {
    $shellChoice.set(false)
    const { container } = render(<Plus size={18} />)

    expect(container.querySelector('svg')?.classList.contains('tabler-icon')).toBe(true)

    expect(container.querySelector('svg')?.dataset.iconSet).toBeUndefined()
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('18')

    act(() => $shellChoice.set(true))

    expect(container.querySelector('svg')?.dataset.iconSet).toBeUndefined()
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('18')
  })

  it('draws tool rows with a vector icon in the portal', () => {
    $shellChoice.set(true)
    const { container } = render(<ToolIcon name="terminal" />)

    expect(container.querySelector('svg')?.dataset.iconSet).toBe('vector')
    expect(container.querySelector('svg')?.dataset.vectorIcon).toBe('terminal')
  })
})
