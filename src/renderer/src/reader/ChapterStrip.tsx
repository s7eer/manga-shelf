import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import type { PageView } from '../../../shared/work-view'
import type { PageSize } from '../pdf/renderer'
import { Glide } from './glide'
import { DEFAULT_SIZE, downwardBox } from './layout'
import {
  READING_LINE, anchorAt, anchorOf, keepSeen, layoutStrip, placeAt, stepFrom, throughChapter, topThrough, windowTop,
  type Anchor, type Laid, type Place, type StripChapter, type StripLayout, type StripMeasures
} from './strip-math'

/** Where to go. A new object is a new jump, also to a chapter that is in the strip already. */
export interface StripStart {
  chapter: string
  /** -1 is the end of the chapter: arriving from the one after it. */
  page: number
  /** How far down the page the reading line was; without it the page starts at the top of the window. */
  share?: number
}

export interface StripApi {
  /** A step up or down: Space, Page Down. */
  step(direction: 1 | -1): void
  /** Run up or down until `release`. */
  hold(direction: 1 | -1): void
  release(): void
  /** To a page of the chapter being read, or to its end (-1). */
  goTo(page: number): void
  /** To that much of the chapter being read, 0 to 1. */
  goThrough(through: number): void
  /** The place this very moment, also while it moves. */
  place(): Place | null
  /** The chapter being read as it lies in the strip now. */
  chapter(): StripChapter | null
  /** The same with half a window in heights of that page: a bookmark so near to it is on screen. */
  here(): { place: Place; reach: number } | null
}

/** What the strip gives a chapter: where its pages lie, and which part of the strip is worth drawing. */
export interface StripSlot {
  id: string
  box: StripChapter
  /** Another chapter stands above it: its name is written between the two, in a line this high. */
  head: number
  /** The part of the strip that is drawn, and the part of it that is in the window. */
  near: Stretch
  shown: Stretch
  /** The sizes of its pages as far as they are known, once it has opened. */
  report(id: string, sizes: Sizes): void
  /** It could not be opened, or is tried again. */
  fail(id: string, failed: boolean): void
}

type Sizes = readonly (PageSize | undefined)[]

interface Stretch {
  top: number
  bottom: number
}

interface Props {
  start: StripStart
  viewport: RefObject<HTMLDivElement | null>
  apiRef: Ref<StripApi>
  available: { width: number; height: number; dots?: number }
  view: Pick<PageView, 'strip' | 'stripWidth' | 'fit' | 'zoom'>
  /** The chapter after this one, or null at the end of the work; and the one before it. */
  nextOf(id: string): string | null
  previousOf(id: string): string | null
  renderChapter(slot: StripSlot): ReactNode
  /** The place being read: at every new page, and again when the strip has come to rest. */
  onPlace(place: Place, resting: boolean): void
  /** How much of the chapter has gone by, on every frame that moved. */
  onThrough(through: number): void
  /** Chapters that are read from their start, or from where they were opened. One that came in above is only passed. */
  begun: Set<string>
  /** The end of a chapter that was begun is on screen. An answer of false: that was not its end, more pages have come. */
  onRead(id: string): void | Promise<boolean>
  /** The reader scrolled this far, down or up. */
  onScrolled(by: number): void
  /** Going up from the very top. */
  onBefore(): void
  /** Under the last chapter. */
  end: ReactNode
}

const STRIP: StripMeasures = { gap: 0, above: 0, head: 132, waiting: 420 }
const PAGES: StripMeasures = { gap: 12, above: 8, head: 132, waiting: 420 }
/** The window counts as resting this long after it last moved. */
const REST_MS = 160
/** In windows: what is drawn above and below the one on screen, and how far it may move before that is looked at again. */
const DRAWN = { above: 1.5, below: 3 }
const LEEWAY = { above: 0.5, below: 1 }
/** The next chapter is opened when so many windows are left of this one. */
const NEXT_AHEAD = 4
/** A chapter that ends this many windows above is let go of. Scrolling up so close to the top brings it back. */
const LET_GO = 2
const COME_BACK = 0.6
/** A chapter counts as read with this much of a window of it still below. */
const NEARLY = 0.2

/** The shape of a page whose size is not known yet: like most of the others in its chapter. */
function usualSize(sizes: Sizes): PageSize {
  const shapes = sizes.flatMap((size) => (size && size.width > 0 ? [size.height / size.width] : [])).sort((a, b) => a - b)
  // Not as long as a picture can be: a blank of forty windows would only be in the way.
  return shapes.length ? { width: 1000, height: Math.round(1000 * Math.min(4, shapes[shapes.length >> 1])) } : DEFAULT_SIZE
}

/**
 * Chapters read downwards: the pieces of a strip without gaps, or pages with a small one. The next chapter
 * follows under this one, and those far above are let go of. Only what is near the window is drawn; the place
 * being read stays where it is, whatever comes, goes or changes its size around it.
 */
export function ChapterStrip(props: Props) {
  const { start, viewport, apiRef, available, view, nextOf, renderChapter, end } = props
  const latest = useRef(props)
  latest.current = props
  const measures = view.strip ? STRIP : PAGES

  const [opened, setOpened] = useState(start)
  const [ids, setIds] = useState([start.chapter])
  const [known, setKnown] = useState<ReadonlyMap<string, Sizes>>(new Map())
  /** Chapters that could not be opened. One of them does not end the strip. */
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  /** What is drawn lies around this. */
  const [centre, setCentre] = useState<Anchor>(() => anchorOf(start.chapter, start.page, start.share))
  /** Bumps when changes above the window that waited for it to rest can go in. */
  const [rested, setRested] = useState(0)

  /** The place that stays put. It follows the reader; a correction of the scroll position never moves it. */
  const hold = useRef(centre)
  /** The window has moved: by the wheel, a key, or the scroll bar. */
  const onMoved = useRef(() => {})
  const [glide] = useState(() => new Glide(() => viewport.current, () => onMoved.current()))
  /** Where a correction left the window, so that the scroll event it causes is not taken for the reader's. */
  const corrected = useRef<number | null>(null)
  const lastTop = useRef(0)
  const moving = useRef(false)
  const restTimer = useRef(0)
  /** The page last told to the reader view. */
  const told = useRef<Place | null>(null)
  const read = useRef(new Set<string>())
  const boxes = useRef<{ frame: string; of: Map<string, Laid[]>; waiting: boolean }>({ frame: '', of: new Map(), waiting: false })

  /** Go there at once. */
  const jump = (anchor: Anchor) => {
    glide.stop()
    hold.current = anchor
    told.current = null
    setCentre(anchor)
  }
  if (opened !== start) {
    setOpened(start)
    if (!ids.includes(start.chapter)) setIds([start.chapter])
    jump(anchorOf(start.chapter, start.page, start.share))
  }

  const frame = `${view.strip}|${view.stripWidth}|${view.fit}|${view.zoom}|${available.width}x${available.height}|${available.dots}`
  const layout = useMemo(() => {
    const before = boxes.current.frame === frame ? boxes.current.of : null
    const { chapter, page } = hold.current.place
    const reading = ids.indexOf(chapter)
    const of = new Map<string, Laid[]>()
    let waiting = false
    const chapters = ids.map((id, index) => {
      const sizes = known.get(id)
      if (!sizes) return { id, sizes: null }
      const usual = usualSize(sizes)
      const old = before?.get(id)
      const laid = sizes.map((size, at): Laid => {
        const box = downwardBox(size ?? usual, available, view)
        const was = old?.[at]
        const above = index < reading || (index === reading && at + 1 < page)
        const hangs = above || (index === reading && at + 1 === page && was?.hangs === 'foot') ? 'foot' : 'head'
        // While the wheel moves the window, what hangs on its foot keeps its height: a correction would end the movement.
        if (!moving.current || glide.moving || hangs === 'head' || !was || was.height === box.height) return size ? box : { ...box, hangs }
        waiting = true
        return { width: was.width, height: was.height, hangs, ...(size && was.width === box.width ? { own: box.height } : {}) }
      })
      of.set(id, laid)
      return { id, sizes: laid }
    })
    boxes.current = { frame, of, waiting }
    return layoutStrip(chapters, measures)
    // rested: the changes that waited. All of `view` and `available` is in `frame`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, known, frame, rested])
  /** The strip as it is on screen, for what happens between two renders. */
  const now = useRef<{ layout: StripLayout; known: typeof known; failed: typeof failed; frame: string }>({ layout, known, failed, frame })
  const isKnown = (chapter: string, page: number): boolean => !!now.current.known.get(chapter)?.[page - 1]
  /** The place as it is told: down a page that has not come yet, nothing was read. */
  const placeNow = ({ place }: Anchor, page: number): Place => ({ ...place, page, share: isKnown(place.chapter, page) ? place.share : 0 })

  /** The window has stopped: now what lies above may change, and the place is worth keeping. */
  const rest = () => {
    const root = viewport.current
    if (!root) return
    moving.current = false
    const gone = new Set<string>()
    for (const { id, bottom } of now.current.layout.chapters) {
      if (id === hold.current.place.chapter || bottom > root.scrollTop - root.clientHeight * LET_GO) break
      gone.add(id)
    }
    if (gone.size) setIds((old) => old.filter((id) => !gone.has(id)))
    if (boxes.current.waiting) setRested((value) => value + 1)
    if (told.current) latest.current.onPlace(placeNow(hold.current, told.current.page), true)
  }
  const restSoon = () => {
    window.clearTimeout(restTimer.current)
    restTimer.current = window.setTimeout(rest, REST_MS)
  }

  /** Everything that follows from where the window is. */
  const look = (centred: Anchor) => {
    const root = viewport.current
    if (!root) return
    const { layout, known } = now.current
    const top = root.scrollTop
    const height = root.clientHeight
    const { above } = latest.current.view.strip ? STRIP : PAGES
    const drawn = windowTop(layout, centred, height, above)
    if (hold.current !== centred && (drawn === null || top < drawn - height * LEEWAY.above || top > drawn + height * LEEWAY.below)) setCentre(hold.current)

    const { place } = hold.current
    const chapter = layout.chapters.find((entry) => entry.id === place.chapter)
    if (!chapter?.pages.length) return
    const page = Math.min(chapter.pages.length, place.page)
    // Before the place: whoever is told of it may ask how much has gone by.
    latest.current.onThrough(throughChapter(chapter, top, height))
    if (told.current?.chapter !== place.chapter || told.current.page !== page) {
      told.current = placeNow(hold.current, page)
      latest.current.onPlace(told.current, false)
      restSoon()
    }

    for (const { id, bottom, pages } of layout.chapters) {
      const sizes = known.get(id)
      if (read.current.has(id) || !pages.length) continue
      const { begun } = latest.current
      if (top <= pages[0].top) begun.add(id)
      if (!begun.has(id) || top + height * (1 + NEARLY) < bottom) continue
      // An end that is only guessed at, because its pictures have not come yet, was not read.
      if (!sizes?.[sizes.length - 1] || (id === place.chapter && !sizes[page - 1])) continue
      read.current.add(id)
      void latest.current.onRead(id)?.then((whole) => { if (!whole) read.current.delete(id) })
    }

    const last = layout.chapters[layout.chapters.length - 1]
    // Behind one that did not open it goes on as soon as that is seen, and not before: a site that is down would be asked for all the others.
    const goesOn = last.pages.length ? layout.height - top - height < height * NEXT_AHEAD : now.current.failed.has(last.id) && last.top < top + height
    const next = goesOn ? latest.current.nextOf(last.id) : null
    if (next) setIds((old) => (old.includes(next) ? old : [...old, next]))
  }
  const centreNow = useRef(centre)

  /** Near the top, and somebody wants to go up: the chapter before comes in above. */
  const bringBefore = () => {
    const root = viewport.current
    const first = now.current.layout.chapters[0]
    const isOpen = !!first && (first.pages.length > 0 || now.current.failed.has(first.id))
    const before = root && root.scrollTop < root.clientHeight * COME_BACK && isOpen ? latest.current.previousOf(first.id) : null
    if (before) setIds((old) => (old[0] === first.id ? [before, ...old] : old))
  }

  // Pages above came, went or changed their size, or the window did: the place being read stays where it was.
  const last = ids[ids.length - 1]
  const next = nextOf(last)
  useLayoutEffect(() => {
    const root = viewport.current
    if (!root) return
    if (now.current.frame === frame) hold.current = keepSeen(hold.current, now.current.layout, layout)
    now.current = { layout, known, failed, frame }
    centreNow.current = centre
    const wanted = windowTop(layout, hold.current, root.clientHeight, measures.above)
    if (wanted !== null && Math.abs(wanted - root.scrollTop) >= 0.5) {
      const before = root.scrollTop
      root.scrollTop = wanted
      corrected.current = root.scrollTop
      glide.shift(root.scrollTop - before)
    }
    lastTop.current = root.scrollTop
    look(centre)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, centre, next, failed])

  // Left in the middle of a movement: the place is told while the reader view is still there to keep it.
  useLayoutEffect(() => () => {
    if (told.current) latest.current.onPlace(placeNow(hold.current, told.current.page), true)
    // placeNow reads everything through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const root = viewport.current
    if (!root) return
    const onScroll = onMoved.current = () => {
      const top = root.scrollTop
      if (top === lastTop.current) return
      if (corrected.current === null || Math.abs(top - corrected.current) >= 1) {
        corrected.current = null
        hold.current = anchorAt(now.current.layout, { top, height: root.clientHeight, furthest: root.scrollHeight - root.clientHeight }, isKnown) ?? hold.current
        moving.current = true
        latest.current.onScrolled(top - lastTop.current)
        restSoon()
        if (top < lastTop.current) bringBefore()
      }
      lastTop.current = top
      look(centreNow.current)
    }
    // The wheel and the mouse are stronger than a step or a held key.
    const takeOver = () => glide.stop()
    const onWheel = (event: WheelEvent) => {
      takeOver()
      // At the very top nothing moves, so no scroll event says that somebody wants to go up.
      if (event.deltaY < 0 && !event.ctrlKey) bringBefore()
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    root.addEventListener('wheel', onWheel, { passive: true })
    root.addEventListener('pointerdown', takeOver)
    return () => {
      window.clearTimeout(restTimer.current)
      root.removeEventListener('scroll', onScroll)
      root.removeEventListener('wheel', onWheel)
      root.removeEventListener('pointerdown', takeOver)
      glide.stop()
    }
    // rest, look and bringBefore read everything through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewport, glide])

  useImperativeHandle(apiRef, () => ({
    step(direction) {
      const root = viewport.current
      if (!root) return
      const from = glide.goal().top
      // Two steps ahead of what is seen is enough, however fast the key repeats.
      if (Math.abs(from - root.scrollTop) > root.clientHeight * 2) return
      if (direction < 0 && from <= 1) onBeforeTop()
      else glide.to({ top: stepFrom(now.current.layout, from, root.clientHeight, direction, view.strip, measures.above) })
    },
    hold(direction) {
      if (direction < 0) bringBefore()
      glide.hold(direction)
    },
    release: () => glide.release(),
    goTo: (page) => jump(anchorOf(hold.current.place.chapter, page)),
    goThrough(through) {
      const root = viewport.current
      const { layout } = now.current
      const chapter = layout.chapters.find((entry) => entry.id === hold.current.place.chapter)
      if (!root || !chapter?.pages.length) return
      const top = topThrough(chapter, through, root.clientHeight)
      const place = placeAt(layout, top + root.clientHeight * READING_LINE)
      jump(through > 0 && place ? { place, line: READING_LINE, past: 0 } : anchorOf(chapter.id, 1))
    },
    place: () => told.current && placeNow(hold.current, told.current.page),
    chapter: () => now.current.layout.chapters.find(({ id, pages }) => id === hold.current.place.chapter && pages.length > 0) ?? null,
    here() {
      const place = told.current && placeNow(hold.current, told.current.page)
      const box = place && now.current.layout.chapters.find((entry) => entry.id === place.chapter)?.pages[place.page - 1]
      return box && viewport.current ? { place, reach: viewport.current.clientHeight / 2 / Math.max(1, box.height) } : null
    }
  }))
  const onBeforeTop = () => latest.current.onBefore()

  const report = useRef((id: string, sizes: Sizes) => setKnown((old) => (old.get(id) === sizes ? old : new Map(old).set(id, sizes))))
  const fail = useRef((id: string, isBroken: boolean) => setFailed((old) => {
    if (old.has(id) === isBroken) return old
    const now = new Set(old)
    if (isBroken) now.add(id)
    else now.delete(id)
    return now
  }))

  const top = windowTop(layout, centre, available.height, measures.above) ?? 0
  const shown = { top, bottom: top + available.height }
  const near = { top: top - available.height * DRAWN.above, bottom: top + available.height * DRAWN.below }
  const widest = layout.chapters.reduce((most, { pages }) => pages.reduce((width, page) => Math.max(width, page.width), most), 0)
  // Pages wider than the window show their middle, and not a margin.
  const overflows = widest > available.width
  useLayoutEffect(() => {
    const root = viewport.current
    if (root && overflows) root.scrollLeft = (root.scrollWidth - root.clientWidth) / 2
  }, [viewport, overflows])
  return (
    <>
      <div className={`vertical-pages${view.strip ? ' is-strip' : ''}`} style={{ height: layout.height, minWidth: widest }}>
        {layout.chapters.map((box, index) => renderChapter({ id: box.id, box, head: index ? measures.head : 0, near, shown, report: report.current, fail: fail.current }))}
      </div>
      {!next && known.has(last) && <div className="vertical-end">{end}</div>}
    </>
  )
}
