import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react'
import { languageOf } from '../../../shared/languages/index'
import type { Chapter, Series } from '../../../shared/types'
import { OtherSites } from '../components/OtherSites'
import { ListOffer } from '../sites/ListOffer'
import { useSecondTry } from '../sites/missing'
import { ShortcutHelp } from '../components/ShortcutHelp'
import { cssVars, SeriesTitle } from '../components/common'
import { ReaderBar } from '../reader/ReaderBar'
import { useReaderSpace } from '../reader/useReaderSpace'
import { useShortcutHelp } from '../reader/useShortcutHelp'
import { useWhereabouts } from '../reader/useWhereabouts'
import { useAwayDrive } from '../library/away'
import { readSet, useLibrary } from '../state/library'
import { useNav, type Route } from '../state/nav'
import { backLabelOf } from '../state/back-label'
import { asksSomething } from '../translate/useTranslation'
import { TranslationPlates } from '../translation-files/menu'
import { novelTranslations } from './translated'
import { placeOf } from './column'
import { novelSections } from './contents'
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
import { useBars, type NovelPanel } from './useBars'
import { LINE, useColumn } from './useColumn'
import { useEnding } from './useEnding'
import { useFlow } from './useFlow'
import { useKeepPlace } from './useKeepPlace'
import { useNovelTranslation } from './useNovelTranslation'
import { NOVEL_MOUSE, novelShortcuts, useNovelKeys } from './useNovelKeys'
import { novelPrefs, setNovelPrefs, useNovelPrefs } from './usePrefs'
import { useReadAloud } from './useReadAloud'
import { useVoice } from './useVoice'
import { VoiceKeys, VoicePanel, voiceSays } from './VoicePanel'

/** Room beside the column in a narrow window. */
const SIDE = 28

interface Props {
  series: Series
  route: Extract<Route, { name: 'novel' }>
  fullscreen: boolean
  setFullscreen(on: boolean): void
}

/** The reader for novels: one column of text that runs on from chapter to chapter. */
export function NovelReader({ series, route, fullscreen, setFullscreen }: Props) {
  const { library, markRead, toggleBookmark } = useLibrary()
  const { back, stack } = useNav()
  const prefs = useNovelPrefs()
  const viewport = useRef<HTMLDivElement>(null)
  const bars = useBars()
  const flow = useFlow(series, route.chapterKey)
  const space = useReaderSpace(viewport)
  const [contents, setContents] = useState(false)
  const [finding, setFinding] = useState(false)
  const contentsButton = useRef<HTMLButtonElement>(null)
  const [picture, setPicture] = useState<{ src: string; alt: string } | null>(null)
  /** What the voice is doing, for what is set up before it: reading, and in which chapter. */
  const speaking = useRef<{ now: boolean; key: string | null }>({ now: false, key: null })
  const { helpOpen, helpButtonRef, openHelp, hideHelp } = useShortcutHelp()

  /* ---------- the look of the page ---------- */
  const faces = useMemo(bookFaces, [])
  const width = Math.min(prefs.size * COLUMN_WIDTH[prefs.column], space.width - 2 * SIDE)

  /* ---------- the column ---------- */
  const where = useWhereabouts(series, 'text')
  const paceNow = useRef<Pace | null>(null)
  const translated = useSyncExternalStore(novelTranslations.subscribe, novelTranslations.version)
  const layout = [prefs.size, prefs.line, prefs.column, space.width, translated].join('/')
  const column = useColumn({
    viewport, flow, layout,
    start: useMemo(() => placeOf(route.chapterKey, route.paragraph), []), // eslint-disable-line react-hooks/exhaustive-deps
    onScrolled: (by) => { bars.scrolled(by); where.scrolled(by / space.height) },
    onWords: (words) => { if (words === null || speaking.current.now) paceNow.current?.forget(); else paceNow.current?.moved(words, performance.now()) },
    onEnd: (key) => { markRead(series.id, key); where.finished(key) },
    needed: (key) => key === speaking.current.key
  })
  const { reading } = column
  const item = flow.items.find((entry) => entry.chapter.key === reading.key) ?? flow.items[0]
  const ending = useEnding(series, flow.items.find((entry) => !flow.beside(entry.chapter.key, 1))?.chapter.file ?? null)
  const drive = useAwayDrive(series, flow.items.some(({ error }) => !!error))
  useEffect(() => { if (item?.error) where.failed(item.chapter.key) }, [item, where])

  /* ---------- the translation ---------- */
  const translation = useNovelTranslation({ flow, item, series, work: series.title, n: reading.n, percent: reading.percent })
  const rtl = translation.visible ? languageOf(translation.language).direction === 'rtl' : item?.laid?.text.dir === 'rtl'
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
    const lines = translation.of(entry)?.lines
    if (lines?.[n] !== undefined) return lines[n]
    return n === 0 ? (entry.laid.titled ? null : entry.laid.title) : entry.laid.paragraphs[n - 1] ?? null
  }, [flow.items, translated]) // eslint-disable-line react-hooks/exhaustive-deps
  const langOf = useCallback((key: string, n: number): string => {
    const entry = flow.items.find((one) => one.chapter.key === key)
    return entry && translation.of(entry)?.lines[n] !== undefined ? translation.language : entry?.laid?.lang ?? 'en'
  }, [flow.items, translated, translation.language]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- reading aloud ---------- */
  const arrived = `${translated}|${flow.items.map((entry) => entry.chapter.key + (entry.laid ? '+' : '')).join('|')}`
  const voice = useVoice({ flow, textOf, langOf, version: arrived })
  speaking.current = { now: voice.state === 'playing', key: voice.at?.key ?? null }
  const aloud = useReadAloud({ voice, column, viewport, named: (key) => textOf(key, 0) !== null, version: arrived, translation: translation.shown })
  const toggleVoice = (): void => { bars.setPanel(null); aloud.toggle() }

  // A voice that was paused, and left behind on the page, no longer says where the person is.
  useKeepPlace({ series, flow, column, item, spoken: aloud.away && voice.state !== 'playing' ? null : voice.at, where })
  useEffect(() => {
    const hidden = (): void => { if (document.hidden) paceNow.current?.forget() }
    document.addEventListener('visibilitychange', hidden)
    return () => { document.removeEventListener('visibilitychange', hidden); setFullscreen(false); forgetTexts() }
  }, [setFullscreen])

  /* ---------- going places ---------- */
  // The keys belong to the text, also right after the reader opened.
  useEffect(() => { viewport.current?.focus({ preventScroll: true }) }, [])
  /** To the beginning of a chapter; while it is read aloud, the voice goes along. */
  const toChapter = (key: string): void => { column.jump(placeOf(key, 1)); aloud.toChapter(key) }
  /** Somebody goes to a chapter. One they had not finished opens where they were, if the way back leads there. */
  const openChapter = (key: string): void => {
    const left = voice.on ? null : where.openAt(key)
    where.jump(key)
    if (left) column.jump(placeOf(key, left.page))
    else toChapter(key)
  }
  const wayBack = (): void => {
    if (!where.back) return
    const { chapterKey, page } = where.back
    where.jump(chapterKey)
    if (voice.on) voice.stop()
    column.jump(placeOf(chapterKey, page))
  }
  const goChapter = (step: 1 | -1): void => {
    const target = flow.beside(reading.key, step)
    if (target) openChapter(target.key)
  }
  const toEdge = (edge: 'start' | 'end'): void => {
    aloud.leave()
    where.jump()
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
    aloud.leave()
    where.jump()
    // The percent leave out the words in the window, so its last one is 100: the slider counts the same way.
    const all = laid.words[laid.words.length - 1]
    const [first, last] = [LINE, space.height].map((y) => column.column()?.at(y))
    const inWindow = first?.key !== reading.key ? 0 : (last?.key === reading.key ? wordsBefore(laid, last.n, last.part) : all) - wordsBefore(laid, first.n, first.part)
    const target = (Math.max(0, all - inWindow) * percent) / 100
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
  const panel: NovelPanel | null = bars.panel === 'voice' && !voice.on ? null : bars.panel ?? (voice.on && voice.trouble ? 'voice' : null)
  const togglePanel = (which: NovelPanel): void => bars.setPanel(panel === which ? null : which)
  /** Its note stands where the options are: they make room for it. While it waits for an answer the bars stay. */
  const translate = (): void => { bars.setPanel(null); translation.press() }
  const quiet = bars.quiet && !asksSomething(translation)

  useNovelKeys({
    rtl, speaking: voice.on,
    run: (way, again) => { aloud.leave(); column.hold(way, line * 3, again) }, rest: column.release,
    screen: (way) => { aloud.leave(); column.screen(way, line) }, toEdge, chapter: goChapter, size,
    toggleFullscreen, toggleTranslation: translate, toggleBookmark: mark, toggleVoice, pauseVoice: voice.toggle, sentence: aloud.step,
    contents: () => setContents(true), wayBack, find: () => setFinding(true), openHelp,
    escape: () => {
      if (finding) setFinding(false)
      // What went wrong with the voice stands open by itself: closing it ends reading aloud.
      else if (voice.on && voice.trouble) voice.stop()
      else if (bars.panel) bars.setPanel(null)
      else if (asksSomething(translation)) translation.dismiss()
      else if (fullscreen) setFullscreen(false)
      else back()
    }
  })

  /** The mouse never takes the keys away from the text: after a press on a button Space reads on, or pauses, and does not press it again. */
  const keepFocus = (event: MouseEvent<HTMLElement>): void => {
    if ((event.target as Element).closest('.reader-chrome button, .reader-bottom button, .novel-picture button')) event.preventDefault()
  }
  /** The slider needs the focus while it is dragged, and gives it back. */
  const giveBack = (event: PointerEvent<HTMLElement>): void => {
    if ((event.target as Element).closest('.reader-bottom input')) window.setTimeout(() => viewport.current?.focus({ preventScroll: true }), 0)
  }

  /** A press on the text: from that sentence on while reading aloud, else it shows or hides the bars. */
  const onPress = (event: MouseEvent<HTMLElement>): void => {
    if ((event.target as Element).closest('button, a, input, summary') || window.getSelection()?.toString()) return
    if (!voice.on || !aloud.from(event.clientX, event.clientY)) bars.toggle()
  }

  /* ---------- finding ---------- */
  const lines = item && translation.of(item)?.lines
  const texts = useMemo(() => {
    const laid = item?.laid
    if (!laid || !finding) return []
    return lines ? laid.paragraphs.map((text, index) => lines[index + 1] ?? text) : laid.paragraphs
  }, [item?.laid, lines, finding]) // eslint-disable-line react-hooks/exhaustive-deps
  const goToHit = useCallback((hit: Hit): void => {
    const page = column.column()
    if (!page) return
    aloud.leave()
    where.jump()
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
  const again = useSecondTry(series.web?.sourceId, flow.retry)
  const skip = useRef(toChapter)
  skip.current = toChapter
  const onSkip = useCallback((key: string) => { const next = flow.beside(key, 1); if (next) skip.current(next.key) }, [flow.beside]) // eslint-disable-line react-hooks/exhaustive-deps
  const onPicture = useCallback((src: string, alt: string) => setPicture({ src, alt }), [])
  const elsewhere = useCallback(({ file, number }: Chapter) => series.web && (
    <>
      <ListOffer site={series.web.sourceId} />
      {Number.isFinite(number) && <OtherSites sourceId={series.web.sourceId} url={series.web.url} title={series.title} chapter={number} novel wanted={{ chapterUrl: file, page: 1 }} />}
    </>
  ), [series.web?.url, series.title]) // eslint-disable-line react-hooks/exhaustive-deps

  const backLabel = backLabelOf(stack[stack.length - 2]?.route, library.series)
  return (
    <div className={`reader novel-reader${fullscreen ? ' is-fullscreen' : ''}${quiet ? ' is-quiet' : ''}`} data-paper={prefs.paper} data-speaking={voice.on || undefined} onMouseDown={keepFocus} onPointerUp={giveBack}
      style={cssVars({
        '--novel-size': `${prefs.size}px`, '--novel-line': prefs.line, '--novel-column': `${Math.round(width)}px`,
        '--novel-latin': faces.latin.family, '--novel-arabic': faces.arabic.family, '--novel-arabic-scale': faces.arabic.scale
      })}>
      <ReaderBar
        backId="reader-back" backLabel={backLabel} onBack={back}
        titleId="novel-title" title={<bdi>{item?.chapter.label ?? ''}</bdi>} detail={<SeriesTitle title={series.title} />}
        hintId="reader-hint" hint="Scroll to read. The next chapter follows under this one."
        fullscreen={fullscreen} onFullscreen={toggleFullscreen}
        chapters={{ open: contents, buttonRef: contentsButton, onToggle: () => setContents(true) }}
        way={where.back && { words: where.back.words, onBack: wayBack }}
        bookmarked={bookmarked} marks="paragraph" onBookmark={mark}
        helpOpen={helpOpen} helpButtonRef={helpButtonRef} onHelp={openHelp}
      />
      {finding && item?.laid && (
        <NovelFind chapter={reading.key} texts={texts} from={reading.n} drawn={drawnParagraphs} version={`${layout}/${reading.n}`} onGo={goToHit}
          onClose={() => { setFinding(false); viewport.current?.focus({ preventScroll: true }) }} />
      )}
      <div className="reader-viewport novel-viewport" ref={viewport} tabIndex={0} role="group" aria-label="The text" aria-describedby="reader-hint" onClick={onPress}>
        <div className="novel-flow">
          {flow.items.map((entry) => {
            const shownLines = translation.of(entry)
            const next = flow.beside(entry.chapter.key, 1)
            return (
              <NovelChapter key={entry.chapter.key} item={entry} drawn={column.drawnOf(entry)} heights={column.heights} layout={layout}
                metrics={metrics[shownLines?.done ? languageOf(translation.language).direction : entry.laid?.text.dir ?? 'ltr']} translation={shownLines} language={translation.language}
                last={next ? null : ending}
                away={drive} onRetry={again.run} tryAgain={again.label} onSkip={next ? onSkip : null} elsewhere={elsewhere} onPicture={onPicture} />
            )
          })}
        </div>
      </div>
      <NovelDock
        rtl={rtl} percent={reading.percent} left={item?.laid ? timeLeft(reading.left, pace.wordsPerMinute) : ''} onSeek={seek}
        previous={flow.beside(reading.key, -1)?.label ?? null} next={flow.beside(reading.key, 1)?.label ?? null} onChapter={goChapter}
        finding={finding} onFind={() => setFinding((on) => !on)}
        voiceKeys={voice.on && !voice.trouble ? <VoiceKeys voice={voice} /> : null}
        voiceNote={aloud.away ? <button type="button" className="link-button" onClick={aloud.toSentence}>Go to the sentence</button> : voice.on ? voiceSays(voice) : null}
        speaking={voice.on} onVoice={() => { if (voice.on) togglePanel('voice'); else toggleVoice() }}
        translation={translation} onTranslate={translate} panel={panel} onLook={() => togglePanel('look')}
      >
        <NovelLook open={panel === 'look'} prefs={prefs} language={translation.language} onChange={(change: Partial<NovelPrefs>) => setNovelPrefs(change)} onSize={size}
          translation={translation.donePages > 0 && !translation.already ? translation.shown : null} onTranslation={translation.show}
          more={!translation.already && <>
            {translation.donePages > 0 && !translation.working && <button type="button" className="reader-control small" id="translate-again" onClick={() => { bars.setPanel(null); translation.again() }} title="Replaces this chapter's translation with a new one.">Translate this chapter again</button>}
            <TranslationPlates work={series} chapter={item?.chapter} laid={item?.laid} translation={translation} />
          </>} />
        {panel === 'voice' && <VoicePanel voice={voice} />}
      </NovelDock>
      <NovelContents open={contents} onClose={() => setContents(false)} title={series.title} sections={sections} chapters={series.chapters}
        current={reading.key} note={`${reading.percent}%`} left={where.back && { key: where.back.chapterKey, inside: where.back.inside }} read={read} fresh={fresh} onOpen={openChapter} />
      <PictureView picture={picture} onClose={() => setPicture(null)} />
      {/* The browser gives the focus back to where it was: to the text, so that Space reads on. */}
      <ShortcutHelp open={helpOpen} rtl={rtl} groups={novelShortcuts(rtl)} footnote={NOVEL_MOUSE} onClose={hideHelp} returnFocus={() => {}} />
    </div>
  )
}
