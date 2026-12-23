import type { ReactNode } from 'react'
import { variantLabel } from '../../../shared/scan-rules'
import type { FitMode, ReaderMode } from '../../../shared/types'

const FITS: { value: FitMode; label: string }[] = [
  { value: 'height', label: 'Fit height' },
  { value: 'width', label: 'Fit width' },
  { value: 'original', label: 'Original' }
]

export interface ReaderToolsProps {
  open: boolean
  mode: ReaderMode
  fit: FitMode
  zoom: number
  rtl: boolean
  offset: boolean
  onFit(fit: FitMode): void
  onZoom(factor: number): void
  onZoomReset(): void
  onDirection(rtl: boolean): void
  onOffset(): void
  /** Editions of the chapter (library only); the group is hidden when empty. */
  variants?: string[]
  variant?: string | null
  onVariant?(variant: string | null): void
  /** Chapter buttons (the web reader). */
  children?: ReactNode
  /** Slower or rarer actions, at the foot. */
  more?: ReactNode
}

/** "Page view": size, zoom, direction, spread offset and editions. Shared by both readers. */
export function ReaderTools(props: ReaderToolsProps) {
  const { mode, fit, zoom, rtl, offset, variants = [], variant = null } = props
  return (
    <div className="reader-tools" id="reader-tools" role="group" aria-label="Page view" hidden={!props.open}>
      {variants.length > 0 && props.onVariant && (
        <Option label="Edition">
          <button type="button" aria-pressed={variant === null} onClick={() => props.onVariant?.(null)}>B&amp;W</button>
          {variants.map((name) => <button key={name} type="button" aria-pressed={variant === name} onClick={() => props.onVariant?.(name)}>{variantLabel(name)}</button>)}
        </Option>
      )}
      <Option label="Fit" title="Page size">
        {FITS.map((item) => <button key={item.value} type="button" aria-pressed={fit === item.value} onClick={() => props.onFit(item.value)}>{item.label}</button>)}
      </Option>
      <Option label="Zoom">
        <button type="button" aria-label="Zoom out" onClick={() => props.onZoom(1 / 1.1)}>&#8722;</button>
        <button type="button" className="zoom-value" aria-label="Reset zoom" onClick={props.onZoomReset}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Zoom in" onClick={() => props.onZoom(1.1)}>+</button>
      </Option>
      <Option label="Reading direction">
        <button type="button" aria-pressed={rtl} onClick={() => props.onDirection(true)}>Right to left</button>
        <button type="button" aria-pressed={!rtl} onClick={() => props.onDirection(false)}>Left to right</button>
      </Option>
      {mode === 'spread' && (
        <button type="button" className="reader-switch" role="switch" aria-checked={offset} onClick={props.onOffset}>Offset spreads by one<span aria-hidden="true" /></button>
      )}
      {props.children}
      {props.more && <div className="reader-more" id="reader-more">{props.more}</div>}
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
