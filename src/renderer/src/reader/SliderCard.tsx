import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useMiniNews, type Minis } from './minis'
import { MiniPage, MiniStretch } from './Mini'
import type { Stretch } from './page-grid'
import type { StripChapter } from './strip-math'

/** It never reaches over the edge of the window. */
const EDGE = 8

/** What the slider would go to, over the place it points at. Said to nobody: a screen reader hears the slider itself. */
function SliderCard({ x, label, children }: { x: number; label: string; children?: ReactNode }) {
  const card = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = card.current
    if (!element) return
    element.style.translate = ''
    const { left, right } = element.getBoundingClientRect()
    const by = left < EDGE ? EDGE - left : Math.min(0, window.innerWidth - EDGE - right)
    if (by) element.style.translate = `${by}px`
  })
  return (
    <div ref={card} className="slider-card" style={{ left: x }} aria-hidden="true" data-testid="slider-card">
      {children}
      <span className="slider-card-label" dir="ltr">{label}</span>
    </div>
  )
}

/** Says which pages are wanted for as long as it is there. Those of a site that are not here are not asked for. */
function useWanted(minis: Minis | null, pages: readonly number[]): void {
  const who = useRef({})
  const list = pages.join()
  useEffect(() => { minis?.want(who.current, pages) }, [minis, list]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void minis?.look() }, [minis])
  useEffect(() => { const { current } = who; return () => minis?.want(current, []) }, [minis])
}

interface Common {
  x: number
  label: string
  minis: Minis | null
}

/** The pages that lie open together there. Those that are not on this computer are left out, and only their number is said. */
export function PageCard({ pages, shapeOf, rtl, ...card }: Common & { pages: readonly number[]; shapeOf(page: number): number; rtl: boolean }) {
  const { minis } = card
  useWanted(minis, pages)
  useMiniNews(minis)
  const here = pages.filter((page) => minis?.has(page))
  return (
    <SliderCard x={card.x} label={card.label}>
      {here.length > 0 && <span className="slider-card-pages" dir={rtl ? 'rtl' : 'ltr'}>{here.map((page) => <MiniPage key={page} minis={minis} page={page} shape={shapeOf(page)} />)}</span>}
    </SliderCard>
  )
}

/** What the window would show of the strip there. */
export function StretchCard({ chapter, stretch, ...card }: Common & { chapter: StripChapter; stretch: Stretch }) {
  const { minis } = card
  const pages = chapter.pages.flatMap(({ top, height }, index) => (top < stretch.bottom && top + height > stretch.top ? [index + 1] : []))
  useWanted(minis, pages)
  useMiniNews(minis)
  return (
    <SliderCard x={card.x} label={card.label}>
      {pages.some((page) => minis?.has(page)) && <span className="slider-card-pages"><MiniStretch minis={minis} chapter={chapter} stretch={stretch} /></span>}
    </SliderCard>
  )
}
