/** A cover and its name: the one way a work is drawn in a grid. */
import { useState, type PointerEvent, type ReactNode } from 'react'
import { prefersReducedMotion } from '../state/motion'
import { useNetworkReturn } from '../state/network'
import { SitePicture } from './SitePicture'

interface Props {
  title: string
  thumbnail?: string | null
  /** The cover, when it is not a picture on a site. */
  cover?: ReactNode
  className?: string
  focusKey: string
  /** Four places large, with the name on the cover. */
  first?: boolean
  /** A word on the corner of the cover. */
  mark?: ReactNode
  /** A line under the name. */
  children?: ReactNode
  testId?: string
  onOpen(): void
}

export function WorkCover({ title, thumbnail, large = false }: { title: string; thumbnail: string | null; large?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null)
  useNetworkReturn(broken !== null, () => setBroken(null))
  return (
    <span className="work-cover" aria-hidden="true">
      {thumbnail && broken !== thumbnail
        ? <SitePicture url={thumbnail} size={large ? 'large' : 'card'} loading="lazy" onError={() => setBroken(thumbnail)} />
        : <span className="work-blank">{title.trim().charAt(0).toUpperCase()}</span>}
    </span>
  )
}

/** Written straight to the element: a render per mouse move would make a page of covers stutter. */
function lean(event: PointerEvent<HTMLElement>): void {
  if (event.pointerType === 'touch' || prefersReducedMotion()) return
  const box = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty('--ry', `${(((event.clientX - box.left) / box.width - 0.5) * 16).toFixed(1)}deg`)
  event.currentTarget.style.setProperty('--rx', `${((0.5 - (event.clientY - box.top) / box.height) * 10).toFixed(1)}deg`)
}

export function WorkCard({ title, thumbnail = null, cover, className = '', focusKey, first = false, mark, children, testId, onOpen }: Props) {
  return (
    <button type="button" className={`work${first ? ' is-first' : ''} ${className}`.trim()} data-focus-key={focusKey} data-testid={testId} onClick={onOpen} onPointerMove={lean}>
      {cover ?? <WorkCover title={title} thumbnail={thumbnail} large={first} />}
      {mark}
      <span className="work-name card-name" dir="auto">{title}</span>
      {children}
    </button>
  )
}

/** The grid's own shape while its works are on their way. Not `.work`s: nothing here can be opened. */
export function WorkBones({ count, columns, large }: { count: number; columns: number; large: boolean }) {
  return (
    <div className="works" style={{ '--cols': columns } as React.CSSProperties} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, index) => <span key={index} className={`bone-work${large && index === 0 ? ' is-first' : ''}`} aria-hidden="true"><i className="bone" /><i className="bone" /></span>)}
    </div>
  )
}
