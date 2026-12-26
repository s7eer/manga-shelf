import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { Step } from '../../../shared/spreads'
import { cssVars } from '../components/common'
import { keyName } from './key-name'
import { useMiniNews, type Minis } from './minis'
import { MiniPage, MiniStretch } from './Mini'
import { nextCell, PART_SHAPE, partAt, partsOf, throughOf, USUAL_SHAPE } from './page-grid'
import { leavePictures, wantPictures } from './picture-line'
import type { StripApi } from './ChapterStrip'

/** One press: a page, the two that lie open together, or a part of a strip. */
interface Cell {
  id: string
  label: string
  /** For a screen reader. */
  said: string
  /** It is being read now. */
  here: boolean
  bookmarked: boolean
  /** The pages whose pictures it shows. */
  pages: readonly number[]
  /** Too wide for one column: a double page among single ones. */
  wide?: boolean
  picture: ReactNode
  open(): void
}

/** Pictures are made this far beyond what is in view. */
const AHEAD = '240px 0px'

interface GridProps {
  name: string
  rtl: boolean
  cells: Cell[]
  /** Width of a cell for its height. */
  shape: number
  minis: Minis | null
  onClose(): void
}

/** Cells in rows, over the bar: made as they come into view, and moved through with the arrows. */
function Grid({ name, rtl, cells, shape, minis, onClose }: GridProps) {
  const panel = useRef<HTMLDivElement>(null)
  const latest = useRef(cells)
  latest.current = cells

  useEffect(() => {
    const root = panel.current
    const here = root?.querySelector<HTMLElement>('[aria-current]')
    // From the first page on, unless the one that is read lies further down.
    if (root && here && here.offsetTop + here.offsetHeight > root.clientHeight) here.scrollIntoView({ block: 'center' })
    ;(here ?? root)?.focus({ preventScroll: true })
  }, [])

  // What is in view is wanted, the nearest to what is being read first. A site is asked for it as well: behind the pages of the reader itself.
  const shown = cells.map(({ pages }) => pages.join()).join('|')
  useEffect(() => {
    const root = panel.current
    if (!root || !minis) return
    const who = {}
    const { webImages } = minis.reader
    const seen = new Set<number>()
    void minis.look()
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const index = Number((target as HTMLElement).dataset.cell)
        if (isIntersecting) seen.add(index)
        else seen.delete(index)
      }
      const at = latest.current.findIndex(({ here }) => here)
      const pages = [...new Set([...seen].sort((a, b) => Math.abs(a - at) - Math.abs(b - at)).flatMap((index) => latest.current[index]?.pages ?? []))]
      if (webImages) wantPictures(who, [], pages.filter((page) => !minis.peek(page)).flatMap((page) => webImages[page - 1] ?? []))
      minis.want(who, pages, true)
    }, { root, rootMargin: AHEAD })
    for (const cell of root.querySelectorAll('[data-cell]')) observer.observe(cell)
    return () => {
      observer.disconnect()
      minis.want(who, [])
      leavePictures(who)
    }
  }, [minis, shown])

  const onKeyDown = (event: KeyboardEvent) => {
    // The reader's own keys rest while all pages are shown.
    event.stopPropagation()
    if (event.key === 'Escape' || (keyName(event).toLowerCase() === 'g' && !event.ctrlKey)) { event.preventDefault(); onClose(); return }
    const all = [...(panel.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? [])]
    const from = Math.max(0, all.indexOf(document.activeElement as HTMLElement))
    const to = nextCell(all.map((cell) => cell.getBoundingClientRect()), from, event.key, rtl)
    if (to === null) return
    event.preventDefault()
    all[to]?.focus({ preventScroll: true })
    all[to]?.scrollIntoView({ block: 'nearest' })
  }

  const columns = cells.reduce((sum, { wide }) => sum + (wide ? 2 : 1), 0)
  return (
    <div ref={panel} className="all-pages" id="reader-all-pages" role="dialog" aria-label={name} tabIndex={-1} onKeyDown={onKeyDown} style={cssVars({ '--columns': columns, '--shape': shape })}>
      <div className="all-pages-list" dir={rtl ? 'rtl' : 'ltr'}>
        {cells.map((cell, index) => (
          <button key={cell.id} type="button" className={`all-pages-cell${cell.wide ? ' is-wide' : ''}`} data-cell={index} aria-current={cell.here || undefined} aria-label={cell.said} onClick={cell.open}>
            {cell.picture}
            {cell.bookmarked && <i className="ribbon" aria-hidden="true" />}
            <span className="all-pages-label" dir="ltr">{cell.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

interface Common {
  minis: Minis | null
  onClose(): void
}

/** Wider than its column by more than this, a page gets two of them. */
const ROOM = 1.25

/** All pages of the chapter, as they lie open: from the right where they are read from there. */
export function AllPages({ steps, current, shapeOf, bookmarked, rtl, onPage, ...grid }: Common & {
  steps: readonly Step[]
  /** The pages on the screen. */
  current: readonly number[]
  shapeOf(page: number): number | undefined
  bookmarked: readonly number[]
  rtl: boolean
  onPage(page: number): void
}) {
  const known = steps.flatMap(({ pages }) => pages.flatMap((page) => shapeOf(page) ?? [])).sort((a, b) => a - b)
  const usual = known[known.length >> 1] ?? USUAL_SHAPE
  const shape = usual * Math.max(1, ...steps.map(({ pages }) => pages.length))
  const cells = steps.flatMap(({ pages }): Cell[] => {
    if (!pages.length) return []
    const numbers = pages.join('–')
    const marked = pages.some((page) => bookmarked.includes(page))
    return [{
      id: numbers, label: numbers, said: `${pages.length > 1 ? 'Pages' : 'Page'} ${numbers}${marked ? ', bookmarked' : ''}`,
      here: pages.some((page) => current.includes(page)), bookmarked: marked, pages, wide: pages.reduce((sum, page) => sum + (shapeOf(page) ?? usual), 0) > shape * ROOM,
      picture: <span className="all-pages-spread">{pages.map((page) => <MiniPage key={page} minis={grid.minis} page={page} shape={shapeOf(page) ?? usual} />)}</span>,
      open: () => onPage(pages[0])
    }]
  })
  return <Grid name="All pages" rtl={rtl} cells={cells} shape={shape} {...grid} />
}

/** All of a strip, in parts of one size: its pictures are cut anywhere, and mean nothing to a person. */
export function WholeStrip({ strip, through, window: height, onThrough, ...grid }: Common & {
  strip: StripApi | null
  /** How much of the chapter has gone by. */
  through: number
  /** The height of the window. */
  window: number
  onThrough(through: number): void
}) {
  // Pictures that arrive show how long the strip really is.
  useMiniNews(grid.minis)
  const chapter = strip?.chapter()
  if (!chapter) return null
  const parts = partsOf(chapter)
  const at = partAt(chapter, parts, through, height)
  const cells = parts.map((part, index): Cell => {
    const goes = throughOf(chapter, part.top, height)
    const percent = Math.round(goes * 100)
    return {
      id: String(index), label: `${percent}%`, said: `${percent} percent`, here: index === at, bookmarked: false,
      pages: chapter.pages.flatMap(({ top, height: tall }, page) => (top < part.bottom && top + tall > part.top ? [page + 1] : [])),
      picture: <MiniStretch minis={grid.minis} chapter={chapter} stretch={part} />,
      open: () => onThrough(goes)
    }
  })
  return <Grid name="The whole chapter" rtl={false} cells={cells} shape={1 / PART_SHAPE} {...grid} />
}
