import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Series } from '../../../shared/types'
import { ShortcutHelp } from '../components/ShortcutHelp'
import { cssVars, SeriesTitle } from '../components/common'
import { ReaderBar } from '../reader/ReaderBar'
import { useReaderChrome } from '../reader/useReaderChrome'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useShortcutHelp } from '../reader/useShortcutHelp'
import { readSet, useLibrary } from '../state/library'
import { useNav, type Route } from '../state/nav'
import { novelArabic } from './arabic'
import { placeOf } from './column'
import { novelSections } from './contents'
import { letterAt } from './dom-text'
import { bookFaces } from './faces'
import { wordsBefore, type Metrics } from './laid'
import { NovelChapter } from './NovelChapter'
import { NovelContents } from './NovelContents'
import { NovelDock } from './NovelDock'
import { NovelFind } from './NovelFind'
import { NovelLook } from './NovelLook'
import { Pace, timeLeft } from './pace'
import { PictureView } from './PictureView'
import { COLUMN_WIDTH, DEFAULT_PREFS, SIZES, type NovelPrefs } from './prefs'
import type { Hit } from './search'
import { forgetTexts } from './texts'
import { LINE, useColumn } from './useColumn'
import { useFlow } from './useFlow'
import { useNovelArabic } from './useNovelArabic'
import { novelShortcuts, useNovelKeys } from './useNovelKeys'
import { novelPrefs, setNovelPrefs, useNovelPrefs } from './usePrefs'
import { lightSpoken, useVoice } from './useVoice'
import { VoiceKeys, VoicePanel, voiceSays } from './VoicePanel'

/** Room beside the column in a narrow window. */
const SIDE = 28
/** The place is kept when the page has been still for this long, but only so often, and always when the reader is left. */
const REST_MS = 700
const EVERY_MS = 8000
/** With more than this share of the window above the first paragraph, there is a picture in view. */
const PICTURE_IN_VIEW = 0.35

interface Props {
  series: Series
  route: Extract<Route, { name: 'novel' }>
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

/** The reader for novels: one column of text that runs on from chapter to chapter. */
export function NovelReader({ series, route, fullscreen, setFullscreen }: Props) {
  const { library, setProgress, markRead, markChapterSeen, setChapterMeta, toggleBookmark } = useLibrary()
  const { back, stack } = useNav()
  const prefs = useNovelPrefs()
  const viewport = useRef<HTMLDivElement>(null)
  const chrome = useReaderChrome(false)
  const flow = useFlow(series, route.chapterKey)
  const space = useReaderSpace(viewport)
  const [contents, setContents] = useState(false)
  const [finding, setFinding] = useState(false)
  /** Which options are open over the bar; the bar stays on screen as long as some are (chrome.viewOpen). */
  const [options, setOptions] = useState<'look' | 'voice'>('look')
  const [picture, setPicture] = useState<{ src: string; alt: string } | null>(null)
  const speaking = useRef(false)
  const { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus } = useShortcutHelp()

  /* ---------- the look of the page ---------- */
  const faces = useMemo(bookFaces, [])
  const width = Math.min(prefs.size * COLUMN_WIDTH[prefs.column], space.width - 2 * SIDE)

  /* ---------- the column ---------- */
  const paceNow = useRef<Pace | null>(null)
  const translated = useSyncExternalStore(novelArabic.subscribe, novelArabic.version)
  const layout = [prefs.size, prefs.line, prefs.column, space.width, translated].join('/')
  const column = useColumn({
    viewport, flow, layout,
    start: useMemo(() => placeOf(route.chapterKey, route.paragraph), []), // eslint-disable-line react-hooks/exhaustive-deps
    // The bars leave while reading on, and come back when going back.
    onTravel: (way) => { if (way > 0 && !chrome.viewOpen) chrome.hide(); else if (way < 0 && chrome.quiet) chrome.toggle() },
    onWords: (words) => { if (words === null || speaking.current) paceNow.current?.forget(); else paceNow.current?.moved(words, performance.now()) },
    onEnd: (key) => markRead(series.id, key)
  })
  const { reading } = column
  const item = flow.items.find((entry) => entry.chapter.key === reading.key) ?? flow.items[0]

  /* ---------- Arabic ---------- */
  const arabic = useNovelArabic({ flow, item, series, work: series.title, from: () => column.place().n, percent: reading.percent })
  const rtl = arabic.visible || item?.laid?.text.dir === 'rtl'
  const pace = useMemo(() => {
    const way = rtl ? 'rtl' : 'ltr'
    return new Pace(novelPrefs().pace[way], (learned) => setNovelPrefs({ pace: { ...novelPrefs().pace, [way]: learned } }))
  }, [rtl])
  paceNow.current = pace

  const metricsOf = useCallback((towards: 'rtl' | 'ltr'): Metrics => {
    const face = towards === 'rtl' ? faces.arabic : faces.latin
    const letter = prefs.size * face.scale
    return { letters: Math.max(10, width / (letter * face.letter)), line: letter * prefs.line, gap: letter * 0.7, width }
  }, [faces, prefs.size, prefs.line, width])
  const metrics = useMemo(() => ({ rtl: metricsOf('rtl'), ltr: metricsOf('ltr') }), [metricsOf])

  /* ---------- what the page says, for finding and for the voice ---------- */
  const textOf = useCallback((key: string, n: number): string | null => {
    const entry = flow.items.find((one) => one.chapter.key === key)
    if (!entry?.laid) return null
    const lines = arabic.of(entry)?.lines
    if (lines?.[n] !== undefined) return lines[n]
    return n === 0 ? (entry.laid.titled ? null : entry.laid.title) : entry.laid.paragraphs[n - 1] ?? null
  }, [flow.items, translated]) // eslint-disable-line react-hooks/exhaustive-deps
  const langOf = useCallback((key: string, n: number): string => {
    const entry = flow.items.find((one) => one.chapter.key === key)
    return entry && arabic.of(entry)?.lines[n] !== undefined ? 'ar' : entry?.laid?.lang ?? 'en'
  }, [flow.items, translated]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- reading aloud ---------- */
  const arrived = `${translated}|${flow.items.map((entry) => entry.chapter.key + (entry.laid ? '+' : '')).join('|')}`
  const voice = useVoice({ flow, textOf, langOf, version: arrived })
  speaking.current = voice.state === 'playing'
  /** The person scrolled somewhere else: the page stays there until the voice is in view again. */
  const [away, setAway] = useState(false)
  const follow = useCallback((force: boolean): void => {
    const page = column.column()
    const root = viewport.current
    if (!voice.at) { lightSpoken(null); return }
    if (!page || !root) return
    const element = (key: string, n: number): HTMLElement | null => (n === 0 ? page.article(key)?.querySelector<HTMLElement>('.novel-title') ?? null : page.element(key, n))
    let range = lightSpoken(voice.at, element)
    if (!range && !force) { setAway(true); return }
    if (!range) {
      column.jump({ key: voice.at.key, n: Math.max(1, voice.at.n), part: 0, gap: 0 }, root.clientHeight * 0.3)
      range = lightSpoken(voice.at, element)
      setAway(false)
      return
    }
    const box = range.getBoundingClientRect()
    const height = root.clientHeight
    const inView = box.bottom > 0 && box.top < height
    if (away && !inView && !force) return
    setAway(false)
    if (box.top < height * 0.1 || box.bottom > height * 0.72) column.by(box.top - height * 0.3, true)
  }, [column, voice.at, away])
  useEffect(() => { follow(false) }, [voice.at?.key, voice.at?.n, voice.at?.start, voice.at?.end]) // eslint-disable-line react-hooks/exhaustive-deps
  // Paragraphs that are drawn anew have to be lit anew.
  useEffect(() => {
    const page = column.column()
    if (voice.at && page) lightSpoken(voice.at, (key, n) => (n === 0 ? page.article(key)?.querySelector<HTMLElement>('.novel-title') ?? null : page.element(key, n)))
  }, [column.drawnOf, translated]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const root = viewport.current
    if (!root || !voice.on) return
    const leave = (): void => setAway(true)
    root.addEventListener('wheel', leave, { passive: true })
    root.addEventListener('touchmove', leave, { passive: true })
    return () => { root.removeEventListener('wheel', leave); root.removeEventListener('touchmove', leave) }
  }, [voice.on])
  const startVoice = (): void => {
    if (voice.on) { voice.stop(); if (options === 'voice') chrome.setViewOpen(false); return }
    const place = column.place()
    voice.start(place.key, place.start && textOf(place.key, 0) ? 0 : place.n)
    chrome.setViewOpen(false)
  }
  // The other language: the voice goes on with the same paragraph in it.
  useEffect(() => { if (voice.on && voice.at && voice.state === 'playing') voice.start(voice.at.key, voice.at.n) }, [arabic.shown]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- keeping the place ---------- */
  const keep = useCallback((): void => {
    const place = column.place()
    // Never for a chapter that did not open: a book that was moved must not turn page 200 into page 1.
    const laid = flow.laidOf(place.key)
    if (!laid) return
    let page = place.gap > window.innerHeight * PICTURE_IN_VIEW && place.n > 1 ? place.n - 1 : place.n
    // The voice may be further down the page. A chapter whose end was seen is finished: what comes next is the next one.
    if (voice.at?.key === place.key && voice.at.n > 0) page = voice.at.n
    else if (reading.key === place.key && reading.percent >= 100) page = laid.paragraphs.length
    setProgress(series.id, { chapterKey: place.key, page: Math.max(1, page), variant: null })
  }, [column, flow, series.id, setProgress, voice.at, reading])
  const keepNow = useRef(keep)
  keepNow.current = keep
  const kept = useRef(0)
  useEffect(() => {
    // Every change of the place writes the whole library file, which a weak PC feels: not more often than this.
    const timer = window.setTimeout(() => { kept.current = performance.now(); keepNow.current() }, Math.max(REST_MS, kept.current + EVERY_MS - performance.now()))
    return () => window.clearTimeout(timer)
  }, [reading.key, reading.n, voice.at?.n])
  useEffect(() => {
    // Before the library writes itself for the last time.
    const leaving = (): void => flushSync(() => keepNow.current())
    const away = (): void => { if (document.hidden) { pace.forget(); keepNow.current() } }
    window.addEventListener('beforeunload', leaving, true)
    document.addEventListener('visibilitychange', away)
    return () => { window.removeEventListener('beforeunload', leaving, true); document.removeEventListener('visibilitychange', away) }
  }, [pace])
  useEffect(() => () => { keepNow.current(); setFullscreen(false); forgetTexts() }, [setFullscreen])
  const here = item?.laid ? item.chapter.key : null
  useEffect(() => { if (here) markChapterSeen(series.id, here) }, [here, series.id, markChapterSeen])
  const count = item?.laid?.paragraphs.length
  useEffect(() => { if (here && count) setChapterMeta(series.id, here, null, { pageCount: count }) }, [here, count, series.id, setChapterMeta])

  /* ---------- going places ---------- */
  // The keys belong to the text, also right after the reader opened.
  useEffect(() => { viewport.current?.focus({ preventScroll: true }) }, [])
  const goChapter = (step: 1 | -1): void => {
    const target = flow.beside(reading.key, step)
    if (target) column.jump(placeOf(target.key, 1))
  }
  const toEdge = (edge: 'start' | 'end'): void => {
    const laid = flow.laidOf(reading.key)
    if (edge === 'start' || !laid) column.jump(placeOf(reading.key, 1))
    // A chapter may be a single picture without a paragraph.
    else column.jump({ key: reading.key, n: Math.max(1, laid.paragraphs.length), part: 1, gap: 0 }, space.height * 0.6)
  }
  const seek = (percent: number): void => {
    const laid = flow.laidOf(reading.key)
    if (!laid?.paragraphs.length) return
    if (percent <= 0) { toEdge('start'); return }
    if (percent >= 100) { toEdge('end'); return }
    // Percent leave out the last window, which has nothing below it: close enough for a slider.
    const target = (laid.words[laid.words.length - 1] * percent) / 100
    let n = 1
    for (let low = 1, high = laid.paragraphs.length; low <= high;) {
      const middle = (low + high) >> 1
      if (wordsBefore(laid, middle) <= target) { n = middle; low = middle + 1 } else high = middle - 1
    }
    column.jump({ key: reading.key, n, part: 0, gap: 0 })
  }
  const size = (step: 1 | -1 | 0): void => setNovelPrefs({ size: step === 0 ? DEFAULT_PREFS.size : Math.min(SIZES.most, Math.max(SIZES.least, novelPrefs().size + step * SIZES.step)) })
  const line = prefs.size * prefs.line * (rtl ? faces.arabic.scale : 1)

  const bookmarks = library.bookmarks[series.id] ?? []
  const bookmarked = bookmarks.some((bookmark) => bookmark.chapterKey === reading.key && bookmark.page === reading.n)
  const mark = (): void => { if (flow.laidOf(reading.key)) toggleBookmark(series.id, reading.key, reading.n, null) }
  const toggleFullscreen = useCallback(() => setFullscreen(!fullscreen), [fullscreen, setFullscreen])
  // Trouble with the voice is said at once; its options only when they are asked for.
  const panel = chrome.viewOpen && (options === 'look' || voice.on) ? options : voice.on && voice.trouble ? 'voice' as const : null
  const toggleOptions = (which: 'look' | 'voice'): void => { chrome.setViewOpen(panel !== which); setOptions(which) }

  useNovelKeys({
    rtl, speaking: voice.on,
    lines: (way) => column.by(way * line * 3), screen: (way) => { if (voice.on) setAway(true); column.screen(way, line) }, toEdge, chapter: goChapter, size,
    toggleFullscreen, toggleTranslation: arabic.press, toggleBookmark: mark, toggleVoice: startVoice,
    pauseVoice: voice.toggle, sentence: (step) => { setAway(false); voice.step(step) },
    contents: () => setContents(true), find: () => setFinding(true), openHelp,
    escape: () => {
      if (finding) setFinding(false)
      else if (chrome.viewOpen) chrome.setViewOpen(false)
      else if (fullscreen) setFullscreen(false)
      else back()
    }
  })

  /** The mouse pressed a button or let go of the slider: the keys go back to the text, so Space reads on or pauses. */
  const backToText = (event: PointerEvent<HTMLElement>): void => {
    if (!(event.target as Element).closest('.reader-chrome button, .reader-bottom button, .reader-bottom input')) return
    window.setTimeout(() => { if (!document.querySelector('dialog[open]')) viewport.current?.focus({ preventScroll: true }) }, 0)
  }

  /** A press on the text: from that sentence on while reading aloud, else it shows or hides the bars. */
  const onPress = (event: MouseEvent<HTMLElement>): void => {
    if ((event.target as Element).closest('button, a, input, summary') || window.getSelection()?.toString()) return
    if (voice.on) {
      const found = letterAt(event.clientX, event.clientY)
      const key = found?.paragraph.closest<HTMLElement>('[data-chapter]')?.dataset.chapter
      if (found && key) { setAway(false); voice.start(key, Number(found.paragraph.dataset.n), found.letter); return }
    }
    chrome.toggle()
  }

  /* ---------- finding ---------- */
  const lines = item && arabic.of(item)?.lines
  const texts = useMemo(() => {
    const laid = item?.laid
    if (!laid || !finding) return []
    return lines ? laid.paragraphs.map((text, index) => lines[index + 1] ?? text) : laid.paragraphs
  }, [item?.laid, lines, finding]) // eslint-disable-line react-hooks/exhaustive-deps
  const goToHit = useCallback((hit: Hit): void => {
    const page = column.column()
    if (!page) return
    const height = viewport.current?.clientHeight ?? 0
    const box = page.element(reading.key, hit.n)?.getBoundingClientRect()
    if (!box || box.top < LINE || box.bottom > height * 0.8) column.jump({ key: reading.key, n: hit.n, part: 0, gap: 0 }, height * 0.3)
  }, [column, reading.key])
  const drawnParagraphs = useCallback((): Map<number, HTMLElement> => new Map(
    [...(column.column()?.article(reading.key)?.querySelectorAll<HTMLElement>('[data-n]') ?? [])].map((element) => [Number(element.dataset.n), element])
  ), [column, reading.key])

  const sections = useMemo(() => novelSections(series), [series.chapters, series.volumeMap, series.web]) // eslint-disable-line react-hooks/exhaustive-deps
  const read = useMemo(() => readSet(library, series.id), [library.read[series.id]]) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => new Set(series.newChapters ?? []), [series.newChapters])
  const onRetry = useCallback((key: string) => flow.retry(key), [flow.retry]) // eslint-disable-line react-hooks/exhaustive-deps
  const onSkip = useCallback((key: string) => { const next = flow.beside(key, 1); if (next) column.jump(placeOf(next.key, 1)) }, [flow.beside, column.jump]) // eslint-disable-line react-hooks/exhaustive-deps
  const onPicture = useCallback((src: string, alt: string) => setPicture({ src, alt }), [])

  const previousEntry = stack[stack.length - 2]?.route
  const backLabel = previousEntry?.name === 'shelf' ? series.title : previousEntry?.name === 'source-manga' ? 'the work' : 'Library'
  return (
    <div className={`reader novel-reader${fullscreen ? ' is-fullscreen' : ''}${chrome.quiet ? ' is-quiet' : ''}`} data-paper={prefs.paper} data-speaking={voice.on || undefined} onPointerUp={backToText}
      style={cssVars({
        '--novel-size': `${prefs.size}px`, '--novel-line': prefs.line, '--novel-column': `${Math.round(width)}px`,
        '--novel-latin': faces.latin.family, '--novel-arabic': faces.arabic.family, '--novel-arabic-scale': faces.arabic.scale
      })}>
      <ReaderBar
        backId="reader-back" backLabel={backLabel} onBack={back}
        titleId="novel-title" title={<bdi>{item?.chapter.label ?? ''}</bdi>} detail={<SeriesTitle title={series.title} />}
        hintId="reader-hint" hint="Scroll to read. The next chapter follows under this one."
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        bookmarked={bookmarked} onBookmark={mark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />
      {finding && item?.laid && (
        <NovelFind texts={texts} from={reading.n} drawn={drawnParagraphs} version={`${layout}/${reading.n}`} onGo={goToHit}
          onClose={() => { setFinding(false); viewport.current?.focus({ preventScroll: true }) }} />
      )}
      <div className="reader-viewport novel-viewport" ref={viewport} tabIndex={0} role="group" aria-label="The text" aria-describedby="reader-hint" onClick={onPress}>
        <div className="novel-flow">
          {flow.items.map((entry) => {
            const shownArabic = arabic.of(entry)
            const next = flow.beside(entry.chapter.key, 1)
            return (
              <NovelChapter key={entry.chapter.key} item={entry} drawn={column.drawnOf(entry)} heights={column.heights} layout={layout}
                metrics={metrics[shownArabic?.done ? 'rtl' : entry.laid?.text.dir ?? 'ltr']} arabic={shownArabic}
                last={next ? null : series.web ? 'This is the newest chapter.' : 'The end.'}
                onRetry={onRetry} onSkip={next ? onSkip : null} onPicture={onPicture} />
            )
          })}
        </div>
      </div>
      <NovelDock
        rtl={rtl} percent={reading.percent} left={item?.laid ? timeLeft(reading.left, pace.wordsPerMinute) : ''} onSeek={seek}
        previous={flow.beside(reading.key, -1)?.label ?? null} next={flow.beside(reading.key, 1)?.label ?? null} onChapter={goChapter}
        onContents={() => setContents(true)} finding={finding} onFind={() => setFinding((on) => !on)}
        voiceKeys={voice.on && !voice.trouble ? <VoiceKeys voice={voice} /> : null}
        voiceNote={voice.on && away ? <button type="button" className="link-button" onClick={() => follow(true)}>Go to the sentence</button> : voice.on ? voiceSays(voice) : null}
        speaking={voice.on} onVoice={() => { if (voice.on) toggleOptions('voice'); else startVoice() }}
        arabic={arabic} panel={panel} onLook={() => toggleOptions('look')}
      >
        <NovelLook open={panel === 'look'} prefs={prefs} onChange={(change: Partial<NovelPrefs>) => setNovelPrefs(change)} onSize={size}
          arabic={arabic.donePages > 0 && !arabic.already ? arabic.shown : null} onArabic={arabic.show}
          more={arabic.donePages > 0 && !arabic.working && (
            <button type="button" className="reader-control small" id="translate-again" onClick={() => { chrome.setViewOpen(false); arabic.again() }} title="Throws this chapter's translation away and makes a new one.">Translate this chapter again</button>
          )} />
        {panel === 'voice' && <VoicePanel voice={voice} />}
      </NovelDock>
      <NovelContents open={contents} onClose={() => setContents(false)} title={series.title} sections={sections} chapters={series.chapters}
        current={reading.key} note={`${reading.percent}%`} read={read} fresh={fresh} onOpen={(key) => column.jump(placeOf(key, 1))} />
      <PictureView picture={picture} onClose={() => setPicture(null)} />
      <ShortcutHelp open={helpOpen} rtl={rtl} groups={novelShortcuts(rtl)} onClose={hideHelp} returnFocus={restoreHelpFocus} />
    </div>
  )
}
