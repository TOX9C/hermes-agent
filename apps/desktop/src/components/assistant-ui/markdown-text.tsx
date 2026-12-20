'use client'

import { type TextMessagePartProps, useMessagePartText } from '@assistant-ui/react'
import { type SyntaxHighlighterProps, tailBoundedRemend } from '@assistant-ui/react-streamdown'
import {
  cloneElement,
  type ComponentProps,
  createContext,
  isValidElement,
  memo,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useState
} from 'react'
import { defaultRehypePlugins, defaultRemarkPlugins, Streamdown } from 'streamdown'

import { ExpandableBlock } from '@/components/chat/expandable-block'
import {
  MediaPlaybackAttachment,
  OpenMediaAttachmentLink,
  OpenMediaFailedNote,
  useOpenMediaFile
} from '@/components/chat/media-attachment'
import { PreviewAttachment } from '@/components/chat/preview-attachment'
import { chunkByLines, SyntaxHighlighter } from '@/components/chat/shiki-highlighter'
import { ZoomableImage } from '@/components/chat/zoomable-image'
import { ErrorBoundary } from '@/components/error-boundary'
import { useContributions } from '@/contrib'
import { useMediaImage } from '@/hooks/use-media-image'
import { detectArtifact } from '@/lib/artifact-detect'
import { renderMediaTags } from '@/lib/chat-messages/parts'
import { ExternalLink, normalizeExternalUrl, PrettyLink } from '@/lib/external-link'
import { handleExternalAnchorAuxClick, handleExternalAnchorClick } from '@/lib/external-open'
import { parseGithubPrUrl } from '@/lib/github-pr-links'
import type { createMemoizedMathPlugin } from '@/lib/katex-memo'
import { parseLinearIssueUrl } from '@/lib/linear-issue-links'
import { parseMarkdownIntoBlocksCached } from '@/lib/markdown-blocks'
import { preprocessMarkdown } from '@/lib/markdown-preprocess'
import {
  isBlockedRemoteFileMediaPath,
  isFileMediaPath,
  isMarkdownDocumentPath,
  mediaImagePathFromMarkdownHref,
  mediaKind,
  mediaName,
  mediaPathFromMarkdownHref,
  validImageDimensions
} from '@/lib/media'
import { previewTargetFromMarkdownHref } from '@/lib/preview-targets'
import { remarkSoftBreaks } from '@/lib/remark-soft-breaks'
import { remarkWrittenListNumbers } from '@/lib/remark-written-list-numbers'
import { sessionRefFromMarkdownHref } from '@/lib/session-refs'
import { TOOL_MEDIA_RENDERER_AREA } from '@/lib/tool-media-renderers'
import { remarkTranscriptDirectives } from '@/lib/transcript-directives'
import { cn } from '@/lib/utils'
import { useForcedTextDirection } from '@/store/text-direction'

import { ArtifactCard } from './artifact-card'
import { SessionRefLink } from './directive-text'
import { detectEmbed, extractAlert, MarkdownAlert, RichCodeBlock, UrlEmbed } from './embeds'
import { GithubPrLink } from './github-pr-link'
import { LinearIssueLink } from './linear-issue-link'
import { ResizableMarkdownTable, ResizableMarkdownTh } from './markdown-table'
import { ToolMediaSlot } from './tool-media-slot'
import { paragraphPlainText, TranscriptDirectiveLeaf, useResolvedParagraph } from './transcript-directive'

// Math rendering plugin (KaTeX) — lazy-loaded on the first message whose text
// actually contains a math delimiter (`$`, `\(`, `\[`, or ```math) so chats
// without equations never download/parse the ~253 KB KaTeX bundle on cold boot.
// Once loaded, the memoized plugin stays cached at module scope (see katex-memo.ts).
type MathPlugin = ReturnType<typeof createMemoizedMathPlugin>
type StreamdownProps = ComponentProps<typeof Streamdown>
type StreamdownComponents = NonNullable<StreamdownProps['components']>
type UnifiedPluginFn = (this: unknown, options?: unknown) => unknown
type UnifiedPluginEntry = readonly [UnifiedPluginFn, unknown] | UnifiedPluginFn

let cachedMathPlugins: { math: MathPlugin } | null = null
let mathPluginLoader: Promise<{ math: MathPlugin }> | null = null

function loadMathPlugins(): Promise<{ math: MathPlugin }> {
  if (!mathPluginLoader) {
    mathPluginLoader = import('@/lib/katex-memo').then(({ createMemoizedMathPlugin }) => {
      cachedMathPlugins = { math: createMemoizedMathPlugin({ singleDollarTextMath: true }) }

      return cachedMathPlugins
    })
  }

  return mathPluginLoader
}

function textMayContainMath(text: string): boolean {
  return text.includes('$') || text.includes('\\(') || text.includes('\\[') || text.includes('```math')
}

// Wrap `[plugin, options]` tuples into zero-arg bound attachers so Streamdown's
// ProcessorCache hashes each plugin via O(1) WeakMap identity instead of running
// `JSON.stringify` over the entire rehype-sanitize schema on every Block render.
function bindUnifiedPlugin(entry: UnifiedPluginEntry, overrideOptions?: unknown): UnifiedPluginFn {
  if (Array.isArray(entry)) {
    const [plugin, defaultOptions] = entry
    const options = overrideOptions !== undefined ? overrideOptions : defaultOptions

    return function boundUnifiedPlugin(this: unknown) {
      return plugin.call(this, options)
    }
  }

  return entry as UnifiedPluginFn
}

const CLOBBER_PREFIX = 'user-content-'

const REMARK_PLUGINS = [
  ...Object.values(defaultRemarkPlugins).map(entry => bindUnifiedPlugin(entry as UnifiedPluginEntry)),
  remarkTranscriptDirectives,
  remarkSoftBreaks,
  remarkWrittenListNumbers
] as unknown as NonNullable<StreamdownProps['remarkPlugins']>

const SANITIZE_ENTRY = defaultRehypePlugins.sanitize as UnifiedPluginEntry
const SANITIZE_SCHEMA = Array.isArray(SANITIZE_ENTRY)
  ? { ...(SANITIZE_ENTRY[1] as Record<string, unknown>), clobberPrefix: CLOBBER_PREFIX }
  : { clobberPrefix: CLOBBER_PREFIX }

const REHYPE_PLUGINS = [
  defaultRehypePlugins.raw,
  bindUnifiedPlugin(SANITIZE_ENTRY, SANITIZE_SCHEMA),
  bindUnifiedPlugin(defaultRehypePlugins.harden as UnifiedPluginEntry)
] as unknown as NonNullable<StreamdownProps['rehypePlugins']>

const parseLanguageClass = (className?: string): string => /(?:^|\s)language-([^\s]+)/.exec(className ?? '')?.[1] ?? ''

function followPrefixedFragment(event: MouseEvent<HTMLDivElement>): void {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return
  }

  const anchor = (event.target as Element | null)?.closest?.("a[href^='#']")

  if (!anchor || !event.currentTarget.contains(anchor)) {
    return
  }

  let id: string

  try {
    id = decodeURIComponent(anchor.getAttribute('href')?.slice(1) ?? '')
  } catch {
    return
  }

  if (!id) {
    return
  }

  const target = [...event.currentTarget.querySelectorAll('[id]')].find(
    element => element.id === CLOBBER_PREFIX + id
  )

  if (!target) {
    return
  }

  event.preventDefault()

  if (target instanceof HTMLElement || target instanceof SVGElement) {
    if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) {
      target.tabIndex = -1
    }

    target.focus({ preventScroll: true })
  }

  target.scrollIntoView?.()
}

// Replaces Streamdown's `parseIncompleteMarkdown` (full-text remend per
// flush) with a tail-bounded repair. Must stay module-scope so the prop
// identity is stable across renders.
function preprocessWithTailRepair(text: string): string {
  try {
    return tailBoundedRemend(preprocessMarkdown(text))
  } catch {
    return text
  }
}

function MediaAttachment({ path }: { path: string }) {
  // Never auto-read UNC or remote-host file:// media on render (triggers
  // silent Windows SMB/NTLM auth); keep an explicit click-to-open action.
  if (isBlockedRemoteFileMediaPath(path)) {
    return <OpenMediaAttachmentLink path={path} />
  }

  return mediaKind(path) === 'image' ? (
    <MarkdownImage alt={mediaName(path)} src={path} />
  ) : (
    <MediaPlaybackAttachment path={path} />
  )
}

// Authored labels can be formatted markdown — an inline-code label like
// [`v1.0.1`](url) arrives as a <code> element, not a plain string. Extract
// the text so MarkdownLink can pass it as `fallbackLabel`; dropping it sent
// the link down the title-fetch / URL-slug fallback path instead (#121321).
function childrenToText(children: unknown): string {
  return flattenChildrenToText(children).trim()
}

function flattenChildrenToText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return ''
  }

  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map(flattenChildrenToText).join('')
  }

  if (isValidElement<{ children?: unknown }>(node)) {
    return flattenChildrenToText(node.props.children)
  }

  return ''
}

function isPrivateIPv4([a, b]: number[]): boolean {
  // 0/8, 10/8, 127/8, 169.254/16, 172.16/12, 192.168/16.
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

/** Loopback, unspecified, link-local and RFC 1918 hosts, read from the PARSED hostname, so decimal,
 *  octal, hex, dotted-unicode and percent-encoded spellings are already folded to one form. A bracketed
 *  IPv6 host never gets here: the renderer's URL hardening already shows such a link as blocked. */
function isPrivateNetworkHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true
  }

  const octets = host.split('.')

  return octets.length === 4 && octets.every(octet => /^\d{1,3}$/.test(octet)) && isPrivateIPv4(octets.map(Number))
}

/** In foreign history only an explicit web URL to a public host navigates, and only on a click: no
 *  preview card, title fetch, session reference or foreground file resolution, no credential-bearing
 *  URL, and nothing on this machine or its network. The anchor carries only the sanitized address. */
function PreviewOnlyMarkdownLink({ children, className, href }: ComponentProps<'a'>) {
  let target: URL | null = null

  try {
    target = href && /^https?:\/\//i.test(href.trim()) ? new URL(href.trim()) : null
  } catch {
    target = null
  }

  if (
    !target ||
    !['http:', 'https:'].includes(target.protocol) ||
    target.username ||
    target.password ||
    isPrivateNetworkHost(target.hostname)
  ) {
    return <span>{children}</span>
  }

  return (
    <ExternalLink className={cn('wrap-anywhere', className)} href={target.href}>
      {children}
    </ExternalLink>
  )
}

interface TrackedLinkInput {
  children: ReactNode
  className?: string
  props: Omit<ComponentProps<'a'>, 'children' | 'className' | 'href'>
  target: string
  text: string
}

/** A GitHub pull request or Linear issue link: a short label led by its live state glyph, with a
 *  hover card. A bare URL (or a label that only restates the reference) is shortened; any other
 *  authored label is kept as written. `null` for every other link. */
function trackedLinkPreview({ children, className, props, target, text }: TrackedLinkInput) {
  const prRef = parseGithubPrUrl(target)

  if (prRef) {
    return (
      <GithubPrLink className={className} href={target} label={text} prRef={prRef} {...props}>
        {children}
      </GithubPrLink>
    )
  }

  const issueRef = parseLinearIssueUrl(target)

  if (issueRef) {
    return (
      <LinearIssueLink className={className} href={target} issueRef={issueRef} label={text} {...props}>
        {children}
      </LinearIssueLink>
    )
  }

  return null
}

function renderInternalMarkdownLink(href: string | undefined, children: ReactNode): ReactNode | null {
  const mediaImagePath = mediaImagePathFromMarkdownHref(href)

  if (mediaImagePath) {
    return <MarkdownImage alt={childrenToText(children) || mediaName(mediaImagePath)} src={mediaImagePath} />
  }

  const mediaPath = mediaPathFromMarkdownHref(href)

  if (mediaPath) {
    // A delivered markdown document is renderable content, not an opaque
    // download: route it to the preview rail (which renders .md with a
    // rendered/source toggle) instead of the download-link fallback that
    // `mediaKind() === 'file'` would produce. (#84951)
    //
    // Non-media files (PDFs, data files, anything outside MEDIA_BY_EXT):
    // MediaAttachment's kind==='file' branch is a degraded dead-end (bare
    // "Open <name>" anchor). Route through the preview pipeline instead —
    // the same file card + "Open preview" the bare-path markdown-link
    // branch below produces — so MEDIA: uniformly delivers the richest
    // rendering for every file type.
    const builtIn =
      isMarkdownDocumentPath(mediaPath) || mediaKind(mediaPath) === 'file' ? (
        <PreviewAttachment target={mediaPath} />
      ) : (
        <MediaAttachment path={mediaPath} />
      )

    // The plugin that owns the tool which produced this file may draw it instead.
    return <ToolMediaSlot path={mediaPath}>{builtIn}</ToolMediaSlot>
  }

  const previewTarget = previewTargetFromMarkdownHref(href)

  if (previewTarget) {
    return <PreviewAttachment target={previewTarget} />
  }

  const sessionRef = sessionRefFromMarkdownHref(href)

  return sessionRef ? <SessionRefLink value={sessionRef} /> : null
}

function MarkdownLink({ children, className, href, ...props }: ComponentProps<'a'>) {
  const internalLink = renderInternalMarkdownLink(href, children)

  if (internalLink) {
    return internalLink
  }

  const target = href ? normalizeExternalUrl(href) : href

  if (!target || !/^https?:\/\//i.test(target)) {
    // A plain filesystem href (`[report](/home/user/report.md)`, `file://…`,
    // `~/notes.md`, `C:\…`) names a file on the AGENT's machine. A bare
    // anchor is a dead link there — file:// is blocked in the renderer, and
    // on a remote gateway the path isn't even on this disk. Route it through
    // the preview pipeline instead: normalizeOrLocalPreviewTarget resolves at
    // VIEW time against the session's backend (local reads the file directly;
    // remote fetches it over the authenticated /api/fs bridge), so the same
    // transcript works from every machine that opens it. Media extensions
    // keep their richer inline player.
    const fileHref = href && !href.startsWith('#') && isFileMediaPath(href) ? href : null

    if (fileHref) {
      return (
        <ToolMediaSlot path={fileHref}>
          {mediaKind(fileHref) === 'file' ? (
            <PreviewAttachment target={fileHref} />
          ) : (
            <MediaAttachment path={fileHref} />
          )}
        </ToolMediaSlot>
      )
    }

    const externalNonHttp = Boolean(href && !href.startsWith('#'))

    return (
      <a
        className={cn('ref wrap-anywhere', className)}
        href={href}
        rel={externalNonHttp ? 'noopener noreferrer' : undefined}
        target={externalNonHttp ? '_blank' : undefined}
        {...props}
        onAuxClick={event => {
          props.onAuxClick?.(event)

          if (externalNonHttp) {
            handleExternalAnchorAuxClick(event, href)
          }
        }}
        onClick={event => {
          props.onClick?.(event)

          if (externalNonHttp) {
            handleExternalAnchorClick(event, href)
          }
        }}
      >
        {children}
      </a>
    )
  }

  const text = childrenToText(children)

  // Bare autolink → inline rich embed when a provider matches. Labeled links
  // (`[watch](url)`) stay plain. Desktop only (webview / iframe renderers).
  if (window.hermesDesktop && text && normalizeExternalUrl(text) === target) {
    const embed = detectEmbed(target)

    if (embed) {
      return <UrlEmbed descriptor={embed} />
    }
  }

  const tracked = trackedLinkPreview({ children, className, props, target, text })

  if (tracked) {
    return tracked
  }

  // Always pass the link's own text as the fallback label so a bare URL stays
  // fully visible (#121007): previously this was `undefined` when the child
  // text matched the target URL (the bare-autolink case), so PrettyLink fell
  // through to urlSlugTitleLabel — a host-only label like `ncpssd.org` with
  // the address readable only via hover/inspect. The full URL is the label the
  // sender actually wrote into the chat. Labeled links are unchanged: their
  // authored label already wins display by design.
  const fallbackLabel = text || undefined

  return (
    <PrettyLink className={cn('wrap-anywhere', className)} fallbackLabel={fallbackLabel} href={target} {...props} />
  )
}

// Generated/inline media often arrives as image markdown — `![clip](clip.mp4)`.
// A raw <img> with a video/audio source renders a broken-image icon (the file is
// valid, the browser just can't paint it as an image), so route those sources to
// MediaAttachment, which picks the right <video>/<audio> element (streaming
// protocol + open-externally fallback) by media kind. Detection is
// extension-based via mediaKind(); an extension-less/data/blob video URL still
// resolves to 'file' and falls through to the image path as before.
//
// This is split from the image path because that path is built on hooks: a
// conditional return inside it would have to sit after every hook call, which
// would still fire an image resolve for media we never render as an image.
export function MarkdownImage(props: ComponentProps<'img'>) {
  const rawSrc = typeof props.src === 'string' ? props.src : ''

  // Never auto-fetch UNC or remote-host file:// targets from markdown: on
  // Windows, stat/read opens an outbound SMB session with NTLM auth on render.
  if (isBlockedRemoteFileMediaPath(rawSrc)) {
    return null
  }

  const kind = rawSrc ? mediaKind(rawSrc) : 'file'

  if (kind === 'video' || kind === 'audio') {
    return <MediaAttachment path={rawSrc} />
  }

  return <MarkdownImageContent {...props} />
}

// A cold frame is ~4:3 because that is the envelope an image can occupy here
// (--image-preview-max-width x --image-preview-height): every shape, portrait
// included, fits at the size it would have without a reserved frame. A 16:9
// box shrank every narrower image (a 1080x1920 portrait to 172x306). Warm
// mounts use the measured size instead.
const COLD_IMAGE_RATIO = 4 / 3

function MarkdownImageContent({
  className,
  src,
  alt,
  width,
  height,
  onLoad,
  onError,
  style,
  ...props
}: ComponentProps<'img'>) {
  const rawSrc = typeof src === 'string' ? src : ''
  const image = useMediaImage(rawSrc, COLD_IMAGE_RATIO, validImageDimensions(width, height))
  const { open, openFailed } = useOpenMediaFile(rawSrc)
  const name = mediaName(rawSrc || String(alt || 'image'))

  if (!rawSrc) {
    return null
  }

  // A broken link has nothing to reserve space for: one line, not an empty
  // frame. The one-time shift on error is the lesser cost.
  if (image.failed) {
    return (
      <span className="my-2 block text-sm text-muted-foreground" data-slot="aui_markdown-image">
        Couldn&apos;t load {name}.{' '}
        <button className="ref font-medium text-foreground" onClick={open} type="button">
          Open image
        </button>
        {openFailed && <OpenMediaFailedNote name={name} />}
      </span>
    )
  }

  // The image keeps its natural size (never upscaled) inside the fixed frame;
  // the w-fit container hugs it so the download button and shadow sit on the
  // image, not on the letterbox. Without a frame (a source that failed last
  // time) it lays out as a plain capped image, like before frames existed.
  // The click target takes the frame's height so the image's max-h-full has a
  // definite height to resolve against. Without it a portrait image ignores
  // the cap and paints over the text below the frame (#154409). A button
  // centres its content vertically, so it is a top-aligned flex box: a shorter
  // image stays at the top, under the download button.
  const framed = Boolean(image.frameStyle)

  return (
    <span className="relative my-2 block max-w-full" data-slot="aui_markdown-image" style={image.frameStyle}>
      {image.src ? (
        <ZoomableImage
          {...props}
          alt={alt}
          buttonClassName={framed ? 'flex h-full items-start' : undefined}
          className={cn(
            'm-0 block h-auto w-auto max-w-full rounded-lg object-scale-down shadow-[0_0.0625rem_0.125rem_color-mix(in_srgb,#000_4%,transparent),0_0.625rem_1.5rem_color-mix(in_srgb,#000_5%,transparent)]',
            framed ? 'max-h-full' : 'max-h-(--image-preview-height)',
            className
          )}
          containerClassName={
            framed
              ? 'absolute left-0 top-0 block h-full w-fit'
              : 'block w-fit max-w-[min(100%,var(--image-preview-max-width))]'
          }
          onError={event => {
            image.onError()
            onError?.(event)
          }}
          onLoad={event => {
            image.onLoad(event.currentTarget)
            onLoad?.(event)
          }}
          src={image.src}
          style={style}
        />
      ) : (
        <span className={cn('block overflow-hidden text-sm text-muted-foreground', framed && 'absolute inset-0')}>
          Loading {name}...
        </span>
      )}
    </span>
  )
}

interface MarkdownTextSurfaceProps {
  containerClassName?: string
  containerProps?: ComponentProps<'div'>
  /** This text is the model's private scratchpad (reasoning), so nothing in it
   *  may be promoted into app chrome: no artifact cards from fenced blocks (a
   *  draft must not register artifact versions), and no transcript directives
   *  (a directive the model was only reminding itself about would otherwise
   *  mount a live plugin card inside the thinking block). */
  scratchpad?: boolean
  /** Disable artifact-card promotion for fenced blocks (reasoning text — a
   *  model's scratchpad draft must not register artifact versions). */
  disableArtifacts?: boolean
  /** Foreign history must not load images or mount live transcript directives. */
  previewOnly?: boolean
  /** Re-render the direct text nodes of paragraph-level containers (p / li /
   *  td) — a transcript surface styles its own inline tokens (a Bot Mode room's
   *  routed @mentions) without owning the Markdown pipeline. Nested inline
   *  markup and code are left as rendered. */
  decorateText?: (children: ReactNode) => ReactNode
  /** The reader's explicit Text direction (Appearance). Stamped on the root
   *  and on list/quote boxes in place of their `dir="auto"`, so every prose
   *  block follows it; undefined is Auto and leaves the DOM attribute-free. */
  textDirection?: 'ltr' | 'rtl'
}

// Headings shrink to chat scale rather than the prose default (h1≈xl). Kept
// table-driven so adding/tweaking levels is one row.
const HEADING_SIZES: Record<'h1' | 'h2' | 'h3' | 'h4', string> = {
  h1: 'text-[1.25em] tracking-tight',
  h2: 'text-[1.15em] tracking-tight',
  h3: 'text-[1.075em]',
  h4: 'text-[1em]'
}

const MARKDOWN_CONTAINER_CLASS_NAME = cn(
  'aui-md prose w-full min-w-0 max-w-none overflow-hidden text-[length:var(--conversation-text-font-size)] leading-(--dt-line-height) text-foreground',
  'prose-p:leading-(--dt-line-height) prose-li:leading-(--dt-line-height)',
  'prose-headings:text-foreground prose-strong:text-foreground',
  // Typography styles `pre` as a dark slab: light text (`--tw-prose-pre-code`,
  // gray-200) on a dark bg. We strip its bg for our own light code card but its
  // near-white foreground survives — invisible under the highlighter's opaque token
  // spans, but it's what un-highlighted text inherits (streaming delay,
  // Suspense fallback, budget-exceeded blocks): unreadable in light mode.
  'prose-pre:text-foreground',
  'prose-a:break-words prose-p:[overflow-wrap:anywhere]',
  'prose-li:marker:text-muted-foreground/70',
  'prose-code:rounded-[0.25rem] prose-code:px-[0.1875rem] prose-code:py-px prose-code:font-mono prose-code:text-[0.9em] prose-code:font-normal prose-code:before:content-none prose-code:after:content-none',
  '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&>*+*]:mt-(--paragraph-gap)'
)

const MAX_MARKDOWN_CHARS = 200_000

function HugeTextFallback({ containerClassName, text }: { containerClassName?: string; text: string }) {
  const chunks = useMemo(() => chunkByLines(text, 200), [text])

  return (
    <div
      className={cn(
        'aui-md w-full max-w-none overflow-hidden rounded-[0.625rem] border border-(--ui-stroke-tertiary) font-mono text-[0.7rem] leading-relaxed text-foreground/90',
        containerClassName
      )}
    >
      <ExpandableBlock className="p-2">
        {chunks.map((chunk, index) => (
          <div
            className="whitespace-pre-wrap wrap-anywhere [content-visibility:auto]"
            key={index}
            style={{ containIntrinsicSize: `auto ${chunk.lines * 16}px` }}
          >
            {chunk.text}
          </div>
        ))}
      </ExpandableBlock>
    </div>
  )
}

// Whether the surface's message is still streaming. Read through context, not
// closed over by the `components` table: a table that changes identity when
// the stream ends fails every Block's memo, so the whole message re-parses
// once and every code subtree remounts. Only the consumers below re-render.
const MarkdownStreamingContext = createContext(false)

const parseSettledMarkdownIntoBlocksCached = (markdown: string) => parseMarkdownIntoBlocksCached(markdown, false)

const PARAGRAPH_BASE_CLASS = 'wrap-anywhere leading-(--dt-line-height)'

function StreamingTranscriptDirectiveLeaf({ text }: { text: string }) {
  const streaming = useContext(MarkdownStreamingContext)

  return <TranscriptDirectiveLeaf streaming={streaming} text={text} />
}

function RichMarkdownParagraph({
  children,
  className,
  needsMediaCheck,
  plain,
  ...props
}: ComponentProps<'p'> & { needsMediaCheck: boolean; plain: null | string }) {
  const resolved = useResolvedParagraph(plain)
  // A plugin's tool media renderer draws block content (a card, a viewer), which
  // a <p> cannot hold; a paragraph delivering a MEDIA: file becomes a <div> then.
  const blockMedia = useContributions(TOOL_MEDIA_RENDERER_AREA).length > 0 && needsMediaCheck
  const paragraphClass = className ? cn(PARAGRAPH_BASE_CLASS, className) : PARAGRAPH_BASE_CLASS

  // A paragraph that is one directive renders as the card alone; one that
  // ends in a directive renders as its sentence followed by the card.
  if (resolved) {
    return (
      <>
        {resolved.map((segment, index) =>
          segment.kind === 'directive' ? (
            <StreamingTranscriptDirectiveLeaf key={index} text={segment.source} />
          ) : (
            <p className={paragraphClass} key={index} {...props}>
              {segment.text.trim()}
            </p>
          )
        )}
      </>
    )
  }

  if (blockMedia) {
    return (
      <div className={paragraphClass} data-tool-media-paragraph="" {...(props as ComponentProps<'div'>)}>
        {children}
      </div>
    )
  }

  return (
    <p className={paragraphClass} {...props}>
      {children}
    </p>
  )
}

/**
 * Paragraph override. Almost always a plain `<p>` — but a paragraph that is
 * exactly one `::name{...}` directive claimed by a plugin renders as that
 * plugin's transcript component instead (`transcript.directives` area).
 * Common prose paragraphs stay hook-free so streaming and long-transcript mounts
 * avoid per-paragraph context/store subscriptions and twMerge work.
 */
function MarkdownParagraph({
  children,
  className,
  scratchpad,
  ...props
}: ComponentProps<'p'> & { scratchpad?: boolean }) {
  const plain = scratchpad ? null : paragraphPlainText(children)
  const needsDirective = plain !== null && plain.includes('::')
  const needsMediaCheck = !needsDirective && holdsMediaLink(children)

  if (needsDirective || needsMediaCheck) {
    return (
      <RichMarkdownParagraph
        {...props}
        className={className}
        needsMediaCheck={needsMediaCheck}
        plain={needsDirective ? plain : null}
      >
        {children}
      </RichMarkdownParagraph>
    )
  }

  return (
    <p className={className ? cn(PARAGRAPH_BASE_CLASS, className) : PARAGRAPH_BASE_CLASS} {...props}>
      {children}
    </p>
  )
}

function MarkdownScratchpadParagraph(props: ComponentProps<'p'>) {
  return <MarkdownParagraph {...props} scratchpad />
}

// Every link `MarkdownLink` may hand to a `ToolMediaSlot` (a `MEDIA:` href or a
// bare file path), at any depth (`**[model](/out/a.glb)**`).
function holdsMediaLink(children: ReactNode): boolean {
  if (
    children === null ||
    children === undefined ||
    typeof children === 'string' ||
    typeof children === 'number' ||
    typeof children === 'boolean'
  ) {
    return false
  }

  if (Array.isArray(children)) {
    for (const child of children) {
      if (holdsMediaLink(child)) {
        return true
      }
    }

    return false
  }

  if (!isValidElement<{ children?: ReactNode; href?: unknown }>(children)) {
    return false
  }

  const href = typeof children.props.href === 'string' ? children.props.href : ''

  return (
    (href !== '' && (mediaPathFromMarkdownHref(href) !== null || (!href.startsWith('#') && isFileMediaPath(href)))) ||
    holdsMediaLink(children.props.children)
  )
}

interface MarkdownCodeBlockProps extends SyntaxHighlighterProps {
  /** Fenced blocks may promote to artifact cards (assistant answers only). */
  artifacts: boolean
  previewOnly?: boolean
}

// ```mermaid / ```svg fences route to their lazy renderers; substantial
// html/svg/code fences promote to an artifact card that opens in the right
// rail; every other language falls back to the syntax-highlighted code block,
// which stays plain while streaming and highlights once the stream ends.
function MarkdownCodeBlock({ artifacts, previewOnly, ...props }: MarkdownCodeBlockProps) {
  const streaming = useContext(MarkdownStreamingContext)
  const artifact = artifacts ? detectArtifact(props.language, props.code) : null

  if (artifact) {
    return <ArtifactCard code={props.code} detection={artifact} streaming={streaming} />
  }

  // Foreign text never draws: a ```svg or ```mermaid fence shows its source.
  if (previewOnly) {
    return <SyntaxHighlighter {...props} defer={streaming} />
  }

  return (
    <RichCodeBlock
      code={props.code}
      fallback={<SyntaxHighlighter {...props} defer={streaming} />}
      language={props.language}
      streaming={streaming}
    />
  )
}

const H1_BASE_CLASS = `my-1 font-semibold ${HEADING_SIZES.h1}`
const H2_BASE_CLASS = `my-1 font-semibold ${HEADING_SIZES.h2}`
const H3_BASE_CLASS = `my-1 font-semibold ${HEADING_SIZES.h3}`
const H4_BASE_CLASS = `my-1 font-semibold ${HEADING_SIZES.h4}`
const THEAD_BASE_CLASS = 'm-0 bg-muted/35 text-muted-foreground'
const BLOCKQUOTE_BASE_CLASS = 'border-s-2 border-(--ui-stroke-tertiary) ps-3 text-muted-foreground italic'
const LIST_BASE_CLASS = 'my-1 gap-0'
const LI_BASE_CLASS = 'leading-(--dt-line-height)'
const TD_BASE_CLASS = 'px-2.5 py-1.5 align-top text-[length:var(--conversation-text-font-size)] leading-snug'

const MarkdownH1 = ({ className, ...props }: ComponentProps<'h1'>) => (
  <h1 className={className ? cn(H1_BASE_CLASS, className) : H1_BASE_CLASS} {...props} />
)
const MarkdownH2 = ({ className, ...props }: ComponentProps<'h2'>) => (
  <h2 className={className ? cn(H2_BASE_CLASS, className) : H2_BASE_CLASS} {...props} />
)
const MarkdownH3 = ({ className, ...props }: ComponentProps<'h3'>) => (
  <h3 className={className ? cn(H3_BASE_CLASS, className) : H3_BASE_CLASS} {...props} />
)
const MarkdownH4 = ({ className, ...props }: ComponentProps<'h4'>) => (
  <h4 className={className ? cn(H4_BASE_CLASS, className) : H4_BASE_CLASS} {...props} />
)
// `---` as quiet spacing, not a heavy full-width rule.
const MarkdownHr = (_props: ComponentProps<'hr'>) => <div aria-hidden className="my-3" />
const MarkdownThead = ({ className, ...props }: ComponentProps<'thead'>) => (
  <thead className={className ? cn(THEAD_BASE_CLASS, className) : THEAD_BASE_CLASS} {...props} />
)
const MarkdownPreviewImg = ({ alt }: ComponentProps<'img'>) => <span>{alt}</span>
const MarkdownPreviewP = ({ children, ...props }: ComponentProps<'p'>) => <p {...props}>{children}</p>

function MarkdownCodePre({ node: _node, ...props }: ComponentProps<'pre'> & { node?: unknown }) {
  return <pre {...props} />
}

function MarkdownCodeEl({ node: _node, ...props }: ComponentProps<'code'> & { node?: unknown }) {
  return <code {...props} />
}

const MARKDOWN_CODE_COMPONENTS = { Code: MarkdownCodeEl, Pre: MarkdownCodePre }

interface HastPreNode {
  children?: Array<{ tagName?: string; type?: string }>
}

function MarkdownPre({ children, node, ...rest }: ComponentProps<'pre'> & { node?: HastPreNode }) {
  if (!(node?.children?.some(child => child.type === 'element' && child.tagName === 'code') ?? true)) {
    return <pre {...rest}>{children}</pre>
  }

  return isValidElement(children)
    ? cloneElement(children as ReactElement<{ 'data-block'?: string }>, { 'data-block': 'true' })
    : children
}

function createMarkdownCode(artifacts: boolean, previewOnly?: boolean) {
  return function MarkdownCode({
    children,
    className,
    'data-block': dataBlock,
    node,
    ...props
  }: ComponentProps<'code'> & { 'data-block'?: string; node?: unknown }) {
    if (!dataBlock) {
      // Inline code must not vote when an ancestor resolves `dir="auto"`.
      return (
        <code className={className} dir="ltr" {...props}>
          {children}
        </code>
      )
    }

    if (children === null || children === undefined || typeof children === 'string') {
      return (
        <MarkdownCodeBlock
          artifacts={artifacts}
          code={children ?? ''}
          components={MARKDOWN_CODE_COMPONENTS}
          language={parseLanguageClass(className)}
          node={node as SyntaxHighlighterProps['node']}
          previewOnly={previewOnly}
        />
      )
    }

    return (
      <pre>
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    )
  }
}

const staticComponentsCache = new Map<string, StreamdownComponents>()

function buildMarkdownComponents({
  boxDir,
  decorateText,
  disableArtifacts,
  previewOnly,
  scratchpad
}: {
  boxDir: 'auto' | 'ltr' | 'rtl'
  decorateText?: MarkdownTextSurfaceProps['decorateText']
  disableArtifacts?: boolean
  previewOnly?: boolean
  scratchpad?: boolean
}): StreamdownComponents {
  if (!decorateText) {
    const key = `${boxDir}|${disableArtifacts ? 1 : 0}|${previewOnly ? 1 : 0}|${scratchpad ? 1 : 0}`
    const cached = staticComponentsCache.get(key)

    if (cached) {
      return cached
    }

    const built = createMarkdownComponents({ boxDir, disableArtifacts, previewOnly, scratchpad })
    staticComponentsCache.set(key, built)

    return built
  }

  return createMarkdownComponents({ boxDir, decorateText, disableArtifacts, previewOnly, scratchpad })
}

function createMarkdownComponents({
  boxDir,
  decorateText,
  disableArtifacts,
  previewOnly,
  scratchpad
}: {
  boxDir: 'auto' | 'ltr' | 'rtl'
  decorateText?: MarkdownTextSurfaceProps['decorateText']
  disableArtifacts?: boolean
  previewOnly?: boolean
  scratchpad?: boolean
}): StreamdownComponents {
  const artifacts = !(disableArtifacts || previewOnly || scratchpad)
  const paragraphComponent = decorateText
    ? ({ children, ...props }: ComponentProps<'p'>) =>
        previewOnly ? (
          <p {...props}>{decorateText(children)}</p>
        ) : (
          <MarkdownParagraph {...props} scratchpad={scratchpad}>
            {decorateText(children)}
          </MarkdownParagraph>
        )
    : previewOnly
      ? MarkdownPreviewP
      : scratchpad
        ? MarkdownScratchpadParagraph
        : MarkdownParagraph

  return {
    h1: MarkdownH1,
    h2: MarkdownH2,
    h3: MarkdownH3,
    h4: MarkdownH4,
    p: paragraphComponent,
    a: previewOnly ? PreviewOnlyMarkdownLink : MarkdownLink,
    pre: MarkdownPre,
    code: createMarkdownCode(artifacts, previewOnly),
    hr: MarkdownHr,
    // A `> [!NOTE]`/`[!WARNING]`/... blockquote renders as a GFM alert callout.
    blockquote: ({ children, className, ...props }: ComponentProps<'blockquote'>) => {
      const alert = extractAlert(children)

      if (alert) {
        return <MarkdownAlert type={alert.type}>{alert.body}</MarkdownAlert>
      }

      return (
        <blockquote
          className={className ? cn(BLOCKQUOTE_BASE_CLASS, className) : BLOCKQUOTE_BASE_CLASS}
          dir={boxDir}
          {...props}
        >
          {children}
        </blockquote>
      )
    },
    ul: ({ className, ...props }: ComponentProps<'ul'>) => (
      <ul className={className ? cn(LIST_BASE_CLASS, className) : LIST_BASE_CLASS} dir={boxDir} {...props} />
    ),
    ol: ({ className, ...props }: ComponentProps<'ol'>) => (
      <ol className={className ? cn(LIST_BASE_CLASS, className) : LIST_BASE_CLASS} dir={boxDir} {...props} />
    ),
    li: ({ children, className, ...props }: ComponentProps<'li'>) => (
      <li className={className ? cn(LI_BASE_CLASS, className) : LI_BASE_CLASS} {...props}>
        {decorateText ? decorateText(children) : children}
      </li>
    ),
    table: ResizableMarkdownTable,
    thead: MarkdownThead,
    th: ResizableMarkdownTh,
    td: ({ children, className, ...props }: ComponentProps<'td'>) => (
      <td className={className ? cn(TD_BASE_CLASS, className) : TD_BASE_CLASS} {...props}>
        {decorateText ? decorateText(children) : children}
      </td>
    ),
    img: previewOnly ? MarkdownPreviewImg : MarkdownImage
  } as StreamdownComponents
}

function MarkdownTextSurface({
  containerClassName,
  containerProps,
  decorateText,
  disableArtifacts,
  isRunning,
  previewOnly,
  scratchpad,
  text,
  textDirection
}: MarkdownTextSurfaceProps & { isRunning: boolean; text: string }) {
  // Defer before preprocessing/parsing so urgent flushes bail out at Streamdown's
  // memo boundary and all markdown work runs on the interruptible deferred lane.
  const deferredText = useDeferredValue(text)
  const deferredRunning = useDeferredValue(isRunning)
  // List/quote boxes resolve from content under Auto (see the ul/ol/blockquote
  // notes below); an explicit choice replaces that vote rather than nesting it.
  const boxDir = textDirection ?? 'auto'

  const preprocessed = useMemo(() => preprocessWithTailRepair(deferredText), [deferredText])
  const wantsMath = textMayContainMath(deferredText)
  const [mathPlugins, setMathPlugins] = useState<{ math: MathPlugin } | null>(() => cachedMathPlugins)

  useEffect(() => {
    if (!wantsMath || mathPlugins !== null) {
      return
    }

    let cancelled = false

    void loadMathPlugins().then(loaded => {
      if (!cancelled) {
        setMathPlugins(loaded)
      }
    })

    return () => {
      cancelled = true
    }
  }, [mathPlugins, wantsMath])

  const plugins = wantsMath && mathPlugins ? mathPlugins : undefined

  const components = useMemo(
    () => buildMarkdownComponents({ boxDir, decorateText, disableArtifacts, previewOnly, scratchpad }),
    [boxDir, decorateText, disableArtifacts, previewOnly, scratchpad]
  )

  const resolvedContainerClass = useMemo(() => {
    const extra = containerProps?.className

    if (!containerClassName && !extra) {
      return MARKDOWN_CONTAINER_CLASS_NAME
    }

    const base = containerClassName ? cn(MARKDOWN_CONTAINER_CLASS_NAME, containerClassName) : MARKDOWN_CONTAINER_CLASS_NAME

    return extra ? `${base} ${extra}` : base
  }, [containerClassName, containerProps?.className])

  const handleContainerClick = useMemo(() => {
    const userOnClick = containerProps?.onClick

    if (!userOnClick) {
      return followPrefixedFragment
    }

    return (event: MouseEvent<HTMLDivElement>) => {
      userOnClick(event)
      followPrefixedFragment(event)
    }
  }, [containerProps?.onClick])

  const renderHugeFallback = useCallback(
    () => <HugeTextFallback containerClassName={containerClassName} text={deferredText} />,
    [containerClassName, deferredText]
  )

  if (deferredText.length > MAX_MARKDOWN_CHARS) {
    return <HugeTextFallback containerClassName={containerClassName} text={deferredText} />
  }

  return (
    // Last line of defence for the whole markdown surface — assistant answers,
    // reasoning, tool output and user bubbles all render through here.
    //
    // The pipeline is recursive in several places we don't own (parse5 →
    // `hast-util-from-parse5` on raw HTML, `mdast-util-to-hast` on nested
    // block structure), so pathological content can still throw
    // `RangeError: Maximum call stack size exceeded` from inside Streamdown's
    // render. `clampHtmlNestingDepth` removes the reachable cause we found;
    // this catches whatever we haven't. Without it the throw reaches
    // MessageRenderBoundary, which replaces the whole turn with an error card
    // on every reload, because the offending message is replayed from the
    // session each time.
    //
    // Degrading to HugeTextFallback keeps the text readable and the rest of
    // the transcript alive. The error stays latched for this surface: content
    // that overflowed the stack will overflow again, and remounting per token
    // during streaming would cost far more than the plain rendering saves.
    <ErrorBoundary fallback={renderHugeFallback} label="markdown-render">
      <MarkdownStreamingContext value={deferredRunning}>
        <div
          data-status={deferredRunning ? 'running' : 'complete'}
          {...containerProps}
          className={resolvedContainerClass}
          dir={textDirection ?? containerProps?.dir}
          onClick={handleContainerClick}
        >
          <Streamdown
            components={components}
            isAnimating={deferredRunning}
            lineNumbers={false}
            mode="streaming"
            // Incomplete-markdown repair runs in preprocessWithTailRepair on the
            // full accumulated text; parseIncompleteMarkdown stays false to avoid
            // a second full-text remend pass.
            parseIncompleteMarkdown={false}
            parseMarkdownIntoBlocksFn={
              deferredRunning ? parseMarkdownIntoBlocksCached : parseSettledMarkdownIntoBlocksCached
            }
            plugins={plugins}
            rehypePlugins={REHYPE_PLUGINS}
            remarkPlugins={REMARK_PLUGINS}
          >
            {preprocessed}
          </Streamdown>
        </div>
      </MarkdownStreamingContext>
    </ErrorBoundary>
  )
}

interface MarkdownTextContentProps extends MarkdownTextSurfaceProps {
  isRunning: boolean
  text: string
}

/** Render raw assistant-style message text through the complete Desktop text
 * pipeline. `MEDIA:` directives must be transformed before Markdown rendering
 * so the canonical link component can route them to inline players/previews.
 * Fenced blocks stay plain code (`disableArtifacts`): a transcript rendered
 * outside a session — a Bot Mode group room — has no session to own artifact
 * versions. `media={false}` leaves `MEDIA:` lines as prose: media paths resolve
 * against the ACTIVE gateway, so a message written on another machine (a
 * Connections Bot in a cross-machine room) must not have its path read here —
 * that is a broken image at best and a same-path local file at worst. Such
 * history also passes `previewOnly`: Markdown images, file links, live
 * directive cards and rich fences (```svg, ```mermaid, ```listing, shown as
 * their source) stay inert, and only an explicit web link to a public host
 * opens, on a click. */
export function MessageTextContent({
  decorateText,
  media = true,
  previewOnly = false,
  text
}: Pick<MarkdownTextSurfaceProps, 'decorateText' | 'previewOnly'> & { media?: boolean; text: string }) {
  return (
    <MarkdownTextContent
      decorateText={decorateText}
      disableArtifacts
      isRunning={false}
      previewOnly={previewOnly}
      text={media ? renderMediaTags(text) : text}
    />
  )
}

export function MarkdownTextContent({ isRunning, text, ...surfaceProps }: MarkdownTextContentProps) {
  return <MarkdownTextSurface {...surfaceProps} isRunning={isRunning} text={text} />
}

const MarkdownTextImpl = ({
  containerProps
}: Partial<TextMessagePartProps> & Pick<MarkdownTextSurfaceProps, 'containerProps'> = {}) => {
  const { status, text } = useMessagePartText()
  const textDirection = useForcedTextDirection()

  return (
    <MarkdownTextSurface
      containerProps={containerProps}
      isRunning={status.type === 'running'}
      text={text}
      textDirection={textDirection}
    />
  )
}

export const MarkdownText = memo(MarkdownTextImpl)
