import type { ReactNode } from 'react'
import { variantLabel } from '../../../shared/scan-rules'
import type { FitMode } from '../../../shared/types'
import type { PageView } from '../../../shared/work-view'

const FITS: { value: FitMode; label: string }[] = [
  { value: 'height', label: 'Fit height' },
  { value: 'width', label: 'Fit width' },
  { value: 'original', label: 'Original' }
]

export interface ReaderToolsProps {
  open: boolean
  view: PageView
  /** The zoom as the buttons change it; in a strip it stands for its width. */
  zoom: number
  rtl: boolean
  offset: boolean
  onFit(fit: FitMode): void
  onZoom(factor: number): void
  onZoomReset(): void
  /** Read downwards: pictures against each other in one width, or pages apart. */
  onStrip(strip: boolean): void
  /** Works that were not set themselves open like this one from now on; the button is hidden when they do. */
  onUseForAll?(): void
  onDirection(rtl: boolean): void
  onOffset(): void
  /** Other pages lie side by side in this chapter, one further; and back. */
  onShift(): void
  /** Editions of the chapter (library only); the group is hidden when empty. */
  variants?: string[]
  variant?: string | null
  onVariant?(variant: string | null): void
  /** What goes on beside reading (NextChapterSwitch). */
  children?: ReactNode
  /** Slower or rarer actions, at the foot. */
  more?: ReactNode
}

/** "Page view": size, zoom, direction, spread offset and editions of the open work. Shared by both readers. */
export function ReaderTools(props: ReaderToolsProps) {
  const { view: { mode, fit, strip, stripWidth }, zoom, rtl, offset, variants = [], variant = null } = props
  const downwards = mode === 'vertical'
  const asStrip = downwards && strip
  return (
    <div className="reader-tools" id="reader-tools" role="group" aria-label="Page view" hidden={!props.open}>
      {variants.length > 0 && props.onVariant && (
        <Option label="Edition">
          <button type="button" aria-pressed={variant === null} onClick={() => props.onVariant?.(null)}>B&amp;W</button>
          {variants.map((name) => <button key={name} type="button" aria-pressed={variant === name} onClick={() => props.onVariant?.(name)}>{variantLabel(name)}</button>)}
        </Option>
      )}
      {downwards && (
        <button type="button" className="reader-switch" id="as-strip" role="switch" aria-checked={strip} onClick={() => props.onStrip(!strip)}>Long strip, without gaps<span aria-hidden="true" /></button>
      )}
      {!asStrip && (
        <Option label="Fit" title="Page size">
          {FITS.map((item) => <button key={item.value} type="button" aria-pressed={fit === item.value} onClick={() => props.onFit(item.value)}>{item.label}</button>)}
        </Option>
      )}
      <Option label={asStrip ? 'Width of the long strip' : 'Zoom'}>
        <button type="button" aria-label={asStrip ? 'Narrow the strip' : 'Zoom out'} onClick={() => props.onZoom(1 / 1.1)}>&#8722;</button>
        <button type="button" className="zoom-value" aria-label={asStrip ? 'Back to 800 pixels' : 'Reset zoom'} onClick={props.onZoomReset}>{asStrip ? `${Math.round(stripWidth)} px` : `${Math.round(zoom * 100)}%`}</button>
        <button type="button" aria-label={asStrip ? 'Widen the strip' : 'Zoom in'} onClick={() => props.onZoom(1.1)}>+</button>
      </Option>
      {!asStrip && (
        <Option label="Reading direction">
          <button type="button" aria-pressed={rtl} onClick={() => props.onDirection(true)}>Right to left</button>
          <button type="button" aria-pressed={!rtl} onClick={() => props.onDirection(false)}>Left to right</button>
        </Option>
      )}
      {mode === 'spread' && <>
        <div className="reader-pairs">
          <p>Pairs in this chapter</p>
          <button type="button" className="reader-control small" id="shift-pairs" title="Shift by one page (S)" onClick={props.onShift}>Shift by one</button>
        </div>
        <button type="button" className="reader-switch" role="switch" aria-checked={offset} onClick={props.onOffset}>Shift pages by one in every chapter<span aria-hidden="true" /></button>
      </>}
      {props.children}
      {(props.more || props.onUseForAll) && (
        <div className="reader-more" id="reader-more">
          {props.onUseForAll && <button type="button" className="reader-control small" id="view-for-all" onClick={props.onUseForAll}>Use this view for all series</button>}
          {props.more}
        </div>
      )}
    </div>
  )
}

/** One labelled row of choices. */
export function Option({ label, title = label, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="reader-option">
      <p aria-hidden="true">{title}</p>
      <div className="seg" role="group" aria-label={label}>{children}</div>
    </div>
  )
}
