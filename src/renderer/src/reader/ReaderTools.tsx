import type { ReactNode, RefObject } from 'react'
import { variantLabel } from '../../../shared/scan-rules'
import type { FitMode, ReaderMode, UpscalerStatus } from '../../../shared/types'

const MODES: { value: ReaderMode; label: string }[] = [
  { value: 'spread', label: 'Spread' },
  { value: 'single', label: 'Single page' },
  { value: 'vertical', label: 'Vertical scroll' }
]
const FITS: { value: FitMode; label: string }[] = [
  { value: 'height', label: 'Fit height' },
  { value: 'width', label: 'Fit width' },
  { value: 'original', label: 'Original' }
]

export interface ReaderToolsProps {
  mode: ReaderMode
  fit: FitMode
  zoom: number
  rtl: boolean
  offset: boolean
  fullscreen: boolean
  onMode(mode: ReaderMode): void
  onFit(fit: FitMode): void
  onZoom(factor: number): void
  onZoomReset(): void
  onDirection(): void
  onOffset(): void
  onFullscreen(): void
  /** Editions of the chapter (library only); the group is hidden when empty. */
  variants?: string[]
  variant?: string | null
  onVariant?(variant: string | null): void
  /** Bookmarks (library only); the button is hidden without a handler. */
  bookmarked?: boolean
  onBookmark?(): void
  enhanceOn: boolean
  enhanceStatus: UpscalerStatus | null
  onEnhance(): void
  /** DOM id of the Enhance button (the web reader keeps its own id). */
  enhanceId?: string
  helpOpen: boolean
  helpButtonRef: RefObject<HTMLButtonElement | null>
  onHelp(): void
  /** Extra controls shown before Bookmark/Enhance (the web reader's chapter buttons). */
  children?: ReactNode
  /** Items of the "More" menu; the menu is hidden without them. */
  more?: ReactNode
}

/**
 * The reader's toolbar: layout, fit, zoom, direction, spread offset, editions,
 * bookmark, enhance, fullscreen, "More" and the shortcut sheet. Shared by the
 * library reader and the web reader so both look and work the same.
 */
export function ReaderTools(props: ReaderToolsProps) {
  const { mode, fit, zoom, rtl, offset, fullscreen, variants = [], variant = null } = props
  const enhanceReady = props.enhanceStatus?.available === true
  const enhanceNote = !props.enhanceStatus
    ? 'Checking the upscaler…'
    : enhanceReady
      ? 'Sharpens the pages you read with AI when they are shown larger than their own size.'
      : props.enhanceStatus.reason ?? 'Enhance needs a Vulkan graphics card.'
  return (
    <div className="reader-tools" role="toolbar" aria-label="Reader options">
      <div className="seg" role="group" aria-label="Layout">
        {MODES.map((m) => (
          <button key={m.value} type="button" className="reader-control small" aria-pressed={mode === m.value} onClick={() => props.onMode(m.value)}>{m.label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Fit">
        {FITS.map((f) => (
          <button key={f.value} type="button" className="reader-control small" aria-pressed={fit === f.value} onClick={() => props.onFit(f.value)}>{f.label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Zoom">
        <button type="button" className="reader-control small" aria-label="Zoom out" onClick={() => props.onZoom(1 / 1.1)}>&#8722;</button>
        <button type="button" className="reader-control small zoom-value" aria-label="Reset zoom" onClick={props.onZoomReset}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="reader-control small" aria-label="Zoom in" onClick={() => props.onZoom(1.1)}>+</button>
      </div>
      <button type="button" className="reader-control small" aria-pressed={!rtl} onClick={props.onDirection} title="Reading direction">
        {rtl ? 'Right to left' : 'Left to right'}
      </button>
      {mode === 'spread' && (
        <button type="button" className="reader-control small" aria-pressed={offset} onClick={props.onOffset}>Offset spreads by one</button>
      )}
      {variants.length > 0 && props.onVariant && (
        <div className="seg" role="group" aria-label="Edition">
          <button type="button" className="reader-control small" aria-pressed={variant === null} onClick={() => props.onVariant?.(null)}>B&amp;W</button>
          {variants.map((name) => (
            <button key={name} type="button" className="reader-control small" aria-pressed={variant === name} onClick={() => props.onVariant?.(name)}>{variantLabel(name)}</button>
          ))}
        </div>
      )}
      {props.children}
      {props.onBookmark && (
        <button type="button" className="reader-control small" id="bookmark" aria-pressed={props.bookmarked ?? false} onClick={props.onBookmark}>
          Bookmark <span className="key-hint" aria-hidden="true">B</span>
        </button>
      )}
      <button
        type="button"
        className="reader-control small enhance-toggle"
        id={props.enhanceId ?? 'enhance-toggle'}
        aria-pressed={props.enhanceOn && enhanceReady}
        aria-describedby="enhance-toggle-note"
        disabled={!enhanceReady}
        title={enhanceNote}
        onClick={props.onEnhance}
      >
        Enhance <span className="key-hint" aria-hidden="true">E</span>
      </button>
      <span id="enhance-toggle-note" className="sr-only">{enhanceNote}</span>
      <button type="button" className="reader-control small" aria-pressed={fullscreen} onClick={props.onFullscreen}>
        {fullscreen ? 'Exit fullscreen' : 'Fullscreen'} <span className="key-hint" aria-hidden="true">F</span>
      </button>
      {props.more && (
        <details className="more-menu" id="reader-more">
          <summary className="reader-control small">More</summary>
          <div className="more-items">{props.more}</div>
        </details>
      )}
      <button
        ref={props.helpButtonRef}
        type="button"
        className="reader-control small help-button"
        id="reader-help-button"
        aria-label="Keyboard shortcuts"
        aria-haspopup="dialog"
        aria-controls="reader-help"
        aria-expanded={props.helpOpen}
        onClick={props.onHelp}
      >
        <span aria-hidden="true">?</span>
      </button>
    </div>
  )
}
