import { useCallback, useMemo, type ReactNode, type RefObject } from 'react'
import { stepIndexForPage, type Step } from '../../../shared/spreads'
import type { PageSize } from '../pdf/renderer'
import type { PageReader } from '../translate/page-image'
import { AllPages, WholeStrip } from './AllPages'
import type { StripApi } from './ChapterStrip'
import { leaveKeyboard, returnKeyboard } from './keyboard-place'
import { useMinis } from './minis'
import { USUAL_SHAPE } from './page-grid'
import { PageScrubber } from './PageScrubber'
import { PageCard, StretchCard } from './SliderCard'
import { topThrough } from './strip-math'
import { StripSlider } from './StripSlider'
import type { Through } from './through'

interface Options {
  /** The chapter that is open; null while it is on its way, and when it did not open. */
  reader: PageReader | null
  /** Its pages as they lie open together; read downwards each one lies alone. */
  steps: readonly Step[]
  downwards: boolean
  asStrip: boolean
  /** The pages on the screen, on the card behind them the last one, and the one the slider stands at. */
  current: readonly number[]
  page: number
  rtl: boolean
  bookmarked: number[]
  sizeOf(page: number): PageSize | undefined
  strip: RefObject<StripApi | null>
  through: Through
  /** The height of the window. */
  height: number
  onPage(page: number): void
  onThrough(through: number): void
  /** All pages are shown. */
  open: boolean
  setOpen(open: boolean): void
  /** A page was chosen there: only the page shows now. */
  onChosen(): void
}

export interface PagesButton {
  open: boolean
  name: string
  /** The most that ever stands on it: it keeps its width, and the slider beside it its place. */
  longest: string
  onToggle(): void
}

export interface ChapterPages {
  slider: ReactNode
  /** The view of all pages, while it is open. */
  panel: ReactNode
  button: PagesButton | null
  toggle(): void
}

/** Finding one's way in the open chapter: the slider with a small picture over it, and all pages at once. The same in both readers. */
export function useChapterPages(options: Options): ChapterPages {
  const { reader, downwards, asStrip, current, page, rtl, bookmarked, sizeOf, strip, through, height, onPage, onThrough, open, setOpen, onChosen } = options
  const minis = useMinis(reader, asStrip)
  const count = reader?.pageCount ?? 0
  const alone = useMemo(() => Array.from({ length: downwards ? count : 0 }, (_, index): Step => ({ pages: [index + 1], end: false })), [downwards, count])
  const steps = downwards ? alone : options.steps

  const toggle = useCallback(() => {
    if (!reader) return
    if (open) returnKeyboard()
    else leaveKeyboard()
    setOpen(!open)
  }, [reader, open, setOpen])
  if (!reader) return { slider: null, panel: null, button: null, toggle }

  const shapeOf = (at: number): number | undefined => {
    const size = sizeOf(at)
    return size && size.width / size.height
  }
  const slider = asStrip
    ? <StripSlider through={through} onSeek={onThrough} card={(to, x) => {
      const chapter = strip.current?.chapter()
      const label = `${Math.round(to * 100)}%`
      if (!chapter || open) return null
      const top = topThrough(chapter, to, height)
      return <StretchCard x={x} label={label} minis={minis} chapter={chapter} stretch={{ top, bottom: top + height }} />
    }} />
    : <PageScrubber pageCount={count} currentPage={page} rtl={rtl} bookmarkedPages={bookmarked} onSeek={onPage} card={({ value, x }) => {
      if (open) return null
      const pages = steps[stepIndexForPage(steps, value)]?.pages ?? []
      const label = pages.length > 1 ? `Pages ${pages.join('–')}` : `Page ${value}`
      return <PageCard x={x} label={label} minis={minis} pages={pages} shapeOf={(at) => shapeOf(at) ?? USUAL_SHAPE} rtl={rtl} />
    }} />
  const panel = open && (asStrip
    ? <WholeStrip minis={minis} strip={strip.current} through={through.get()} window={height} onThrough={(to) => { onChosen(); onThrough(to) }} onClose={toggle} />
    : <AllPages minis={minis} steps={steps} current={current} shapeOf={shapeOf} bookmarked={bookmarked} rtl={rtl} onPage={(to) => { onChosen(); onPage(to) }} onClose={toggle} />)
  const longest = asStrip ? '100%' : steps.some(({ pages }) => pages.length > 1) ? `Pages ${count}–${count} of ${count}` : `Page ${count} of ${count}`
  return { slider, panel, button: { open, name: asStrip ? 'The whole chapter' : 'All pages', longest, onToggle: toggle }, toggle }
}
