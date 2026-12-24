import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Column, placeOf, type Drawn, type Place } from './column'
import { Glide } from './glide'
import { chunkOf, share, wordsBefore } from './laid'
import type { Flow, Item } from './useFlow'

/** The line the place is kept at: just under the bar at the top, where a paragraph begins when a chapter is opened. */
export const LINE = 88
/** Text is drawn this many windows beyond the edges. */
const REACH = 1.6
/** Groups drawn around a paragraph that is gone to. */
const AROUND = 3
/** Chapters further away than this many windows are let go of. */
const FAR = 3
const IDLE_MS = 250

/**
 * Does the wheel move the text here? Also over the bars, where a mouse that called them comes to rest.
 * Options and lists scroll themselves, and with Ctrl it changes the letters.
 */
export const movesText = (event: WheelEvent): boolean =>
  !event.ctrlKey && !(event.target as Element).closest('.reader-tools, .translate-note, .novel-find, dialog')

/** Where reading is, for the bars. */
export interface Reading {
  key: string
  /** The paragraph on top. */
  n: number
  /** 0 to 100, through the chapter. */
  percent: number
  /** Words from the top of the window to the end of the chapter. */
  left: number
}

interface Options {
  viewport: RefObject<HTMLDivElement | null>
  flow: Flow
  start: Place
  /** Changes with everything that makes the text run differently: letters, column, language. */
  layout: string
  /** The text itself moved in the window, on (more than 0) or back; not what happens above it. */
  onScrolled(by: number): void
  /** Words read since the last look; null after a jump. */
  onWords(words: number | null): void
  /** The end of a chapter was on screen, or was scrolled past. */
  onEnd(key: string): void
  /** A chapter that stays on the page however far away it is: the voice is reading in it. */
  needed(key: string): boolean
}

export interface ColumnControls {
  drawnOf(item: Item): Drawn | undefined
  heights: ReadonlyMap<string, number>
  reading: Reading
  /** The paragraph on top right now. */
  place(): Place
  /** Go to a place, also in a chapter that is not open yet. `y` is its height in the window. */
  jump(place: Place, y?: number): void
  /** Scroll smoothly by so many pixels more, or `exactly` so many from where the page is now. */
  by(distance: number, exactly?: boolean): void
  /** Move for as long as a key is held; `least` is how far a tap goes. */
  hold(way: 1 | -1, least: number, again: boolean): void
  release(): void
  /** A window of text on or back, with a line or two seen twice. */
  screen(way: 1 | -1, line: number): void
  column(): Column | null
}

/**
 * Scrolling and the place in the text. There is one rule: the paragraph at the
 * line stays there, whatever happens to the page above it (larger letters, the
 * other language, a part of a translation, pictures that arrive, chapters that
 * come and go). `mark` is that paragraph and where it was in the scrolled text;
 * `correct` moves the page by as much as it was moved. Scrolling in between does
 * not matter, as both are measured in the text and not in the window. The
 * browser's own anchoring is off (novel.css), so nothing is corrected twice.
 * One thing the browser does all the same: when the text gets shorter, or the
 * window lower, it pulls the page to the new end before anybody is asked.
 * `stood` is where the page was before that.
 */
export function useColumn({ viewport, flow, start, layout, onScrolled, onWords, onEnd, needed }: Options): ColumnControls {
  const [drawn, setDrawnState] = useState<ReadonlyMap<string, Drawn>>(() => new Map())
  const drawnNow = useRef(drawn)
  const setDrawn = useCallback((next: ReadonlyMap<string, Drawn>) => { drawnNow.current = next; setDrawnState(next) }, [])
  const [reading, setReading] = useState<Reading>({ key: start.key, n: start.n, percent: 0, left: 0 })
  const heights = useRef(new Map<string, number>())
  const mark = useRef<{ place: Place; top: number; line: number } | null>(null)
  /** How far the page was scrolled when it was last looked at, and how tall the window was. */
  const stood = useRef({ top: 0, height: 0 })
  /** Where to go as soon as the text of the chapter is there. `met`: until then its name is shown, and how things stand. */
  const wanted = useRef<{ place: Place; y: number; met: boolean } | null>({ place: start, y: LINE, met: false })
  const columnRef = useRef<Column | null>(null)
  const glideRef = useRef<Glide | null>(null)
  const read = useRef<{ key: string; words: number; all: number } | null>(null)
  const latest = useRef({ flow, onScrolled, onWords, onEnd, needed })
  latest.current = { flow, onScrolled, onWords, onEnd, needed }

  // Heights that were measured with other letters say nothing any more.
  const measuredFor = useRef(layout)
  if (measuredFor.current !== layout) { measuredFor.current = layout; heights.current.clear() }

  const column = useCallback((): Column | null => {
    if (!columnRef.current && viewport.current) columnRef.current = new Column(viewport.current, (key) => latest.current.flow.laidOf(key))
    return columnRef.current
  }, [viewport])

  const topOf = useCallback((place: Place): number | null => {
    const root = viewport.current
    const y = place.start ? column()?.article(place.key)?.getBoundingClientRect().top : column()?.find(place)
    return root && y !== undefined && y !== null ? y + root.scrollTop : null
  }, [viewport, column])

  /** Nobody scrolled the page, the browser pulled it: where it stood is behind its end by now, or the window has another height. */
  const pulled = useCallback((root: HTMLElement): boolean => {
    const { top, height } = stood.current
    return height !== root.clientHeight || top > root.scrollHeight - height + 1
  }, [])

  const correct = useCallback(() => {
    const root = viewport.current
    if (!root) return
    const top = mark.current && topOf(mark.current.place)
    if (mark.current && top !== null) {
      const by = top - mark.current.top
      mark.current.top = top
      mark.current.line += by
      const wants = (pulled(root) ? stood.current.top : root.scrollTop) + by
      if (Math.abs(wants - root.scrollTop) >= 0.5) root.scrollTop = wants
    }
    stood.current = { top: root.scrollTop, height: root.clientHeight }
  }, [viewport, topOf, pulled])

  /** Look at the page after it moved: the place, what has to be drawn, and which chapters are needed. */
  const look = useCallback((jumped = false) => {
    const root = viewport.current
    const page = column()
    const target = wanted.current
    if (!root || !page || (target && !target.met)) return
    correct()
    const { flow: now, onScrolled: scrolled, onWords: words, onEnd: ended } = latest.current
    const height = root.clientHeight
    const before = jumped ? null : mark.current
    const place = page.at(LINE)
    const top = place && topOf(place)
    if (!place || top === null) return
    const line = root.scrollTop + LINE
    mark.current = { place, top, line }
    // Whoever reads somewhere else by now is not pulled away when the chapter arrives.
    if (target && target.place.key !== place.key) wanted.current = null

    // How far the text itself moved: `correct` took out what chapters coming and going above it did.
    const moved = before ? line - before.line : 0
    if (moved) scrolled(moved)
    if (moved < 0 && root.scrollTop < height) now.before()

    const laid = now.laidOf(place.key)
    if (laid) {
      const all = laid.words[laid.words.length - 1]
      const above = place.start ? 0 : wordsBefore(laid, place.n, place.part)
      const bottom = page.at(height)
      const below = !bottom || bottom.key !== place.key ? 0 : all - wordsBefore(laid, bottom.n, bottom.part)
      const last = read.current
      read.current = { key: place.key, words: above, all }
      if (jumped || !last) words(null)
      else if (last.key === place.key) words(above - last.words)
      else if (now.beside(last.key, 1)?.key === place.key) { words(last.all - last.words + above); ended(last.key) }
      else words(null)
      if (below === 0) ended(place.key)
      // In steps of a few seconds of reading, so scrolling does not draw the bars anew for every pixel.
      const next: Reading = { key: place.key, n: place.n, percent: Math.round(share(above, below) * 100), left: Math.round((all - above) / 20) * 20 }
      setReading((old) => (old.key === next.key && old.n === next.n && old.percent === next.percent && old.left === next.left ? old : next))
    } else setReading((old) => (old.key === place.key ? old : { key: place.key, n: 1, percent: 0, left: 0 }))

    const near = page.near(drawnNow.current, height * REACH)
    if (near !== drawnNow.current) {
      // What is taken off the page leaves a box of its own height.
      page.measure(heights.current)
      setDrawn(near)
    }
    const end = root.scrollHeight - root.scrollTop - height
    if (end < height * REACH) now.more()
  }, [viewport, column, correct, topOf, setDrawn])

  /** To the place that is wanted; as long as its text is missing, to the name of its chapter. */
  const arrive = useCallback((text: boolean) => {
    const target = wanted.current
    if (!target) return
    if (text) wanted.current = null
    else target.met = true
    column()?.goTo(text ? target.place : placeOf(target.place.key, 1), target.y)
    mark.current = null
    look(true)
  }, [column, look])

  const jump = useCallback((place: Place, y = LINE) => {
    glideRef.current?.stop()
    const laid = latest.current.flow.laidOf(place.key)
    const there = !!column()?.article(place.key)
    if (!laid || !there) {
      wanted.current = { place, y, met: false }
      // The bars speak of the chapter that was asked for, also while it is on its way or cannot be read.
      setReading({ key: place.key, n: place.n, percent: 0, left: 0 })
      latest.current.flow.open(place.key)
      if (there) arrive(false)
      return
    }
    wanted.current = null
    if (!place.start && !column()!.element(place.key, place.n)) {
      const at = chunkOf(laid, place.n)
      column()!.measure(heights.current)
      flushSync(() => setDrawn(new Map(drawnNow.current).set(place.key, [Math.max(0, at - AROUND), Math.min(laid.chunks.length - 1, at + AROUND)])))
    }
    column()!.goTo(place, y)
    mark.current = null
    look(true)
  }, [column, look, arrive, setDrawn])

  // After every change of the page: first the jump that was waiting for it, else the place is held.
  const signature = flow.items.map((item) => `${item.chapter.key}${item.laid ? '+' : item.error ? '!' : ''}`).join('|')
  useLayoutEffect(() => {
    const target = wanted.current
    const item = target && flow.items.find((entry) => entry.chapter.key === target.place.key)
    // A chapter that could not be read keeps its place waiting for another try.
    if (target && item && (item.laid || !target.met)) arrive(!!item.laid)
    else correct()
  }, [signature, layout, drawn]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const glide = (glideRef.current = new Glide(root))
    let frame = 0
    let idle = 0
    const onScroll = (): void => {
      // Where a hand scrolled it. (`look` puts it back when the browser pulled it.)
      if (!pulled(root)) stood.current.top = root.scrollTop
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => look())
      window.clearTimeout(idle)
      idle = window.setTimeout(() => {
        const height = root.clientHeight
        const { flow: now, needed: stays } = latest.current
        now.release((key) => {
          const box = column()?.article(key)?.getBoundingClientRect()
          return !!box && !stays(key) && (box.bottom < -FAR * height || box.top > (FAR + 2) * height)
        })
      }, IDLE_MS)
    }
    // A hand on the wheel or the page is in charge at once. At the very top there is nothing to scroll, but there is a chapter before.
    const onWheel = (event: WheelEvent): void => {
      if (!movesText(event)) return
      glide.stop()
      if (!root.contains(event.target as Node)) root.scrollBy({ top: event.deltaY })
      if (event.deltaY < 0 && root.scrollTop < root.clientHeight) latest.current.flow.before()
    }
    const onPress = (): void => glide.stop()
    // Pictures arrive, the window changes its size: the text is held before anything is painted.
    const sizes = new ResizeObserver(() => { correct(); onScroll() })
    if (root.firstElementChild) sizes.observe(root.firstElementChild)
    sizes.observe(root)
    const reader = root.parentElement ?? root
    root.addEventListener('scroll', onScroll, { passive: true })
    reader.addEventListener('wheel', onWheel, { passive: true })
    root.addEventListener('pointerdown', onPress, { passive: true })
    return () => {
      glide.stop()
      sizes.disconnect()
      cancelAnimationFrame(frame)
      window.clearTimeout(idle)
      root.removeEventListener('scroll', onScroll)
      reader.removeEventListener('wheel', onWheel)
      root.removeEventListener('pointerdown', onPress)
    }
  }, [viewport, column, correct, pulled, look])

  /** Near the top and on the way up: the chapter before is wanted. */
  const askBefore = useCallback((way: number) => {
    const root = viewport.current
    if (way < 0 && root && root.scrollTop < root.clientHeight) latest.current.flow.before()
  }, [viewport])
  const by = useCallback((distance: number, exactly = false) => {
    askBefore(distance)
    if (exactly) glideRef.current?.to(distance)
    else glideRef.current?.by(distance)
  }, [askBefore])
  const hold = useCallback((way: 1 | -1, least: number, again: boolean) => { askBefore(way); glideRef.current?.hold(way, least, again) }, [askBefore])
  const release = useCallback(() => glideRef.current?.release(), [])

  const drawnOf = useCallback((item: Item): Drawn | undefined => {
    const known = drawn.get(item.chapter.key)
    if (known || !item.laid) return known
    const { chunks } = item.laid
    const target = wanted.current?.place
    if (target?.key === item.chapter.key) {
      const at = chunkOf(item.laid, target.n)
      return [Math.max(0, at - AROUND), Math.min(chunks.length - 1, at + AROUND)]
    }
    // A chapter that joins above is seen from its end, one that joins below from its beginning.
    const { items } = latest.current.flow
    const above = items.findIndex((entry) => entry.chapter.key === item.chapter.key) < items.findIndex((entry) => entry.chapter.key === mark.current?.place.key)
    return above ? [Math.max(0, chunks.length - 1 - 2 * AROUND), chunks.length - 1] : [0, Math.min(chunks.length - 1, 2 * AROUND)]
  }, [drawn])

  return useMemo(() => ({
    drawnOf, heights: heights.current, reading, jump, by, hold, release, column,
    place: () => mark.current?.place ?? wanted.current?.place ?? placeOf(reading.key, reading.n),
    screen: (way: 1 | -1, line: number) => {
      const height = viewport.current?.clientHeight ?? 0
      by(way * Math.max(line, height - Math.max(72, line * 2.2)))
    }
  }), [drawnOf, reading, jump, by, hold, release, column, viewport])
}
