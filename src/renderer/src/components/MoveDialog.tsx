/**
 * "Read here from now on": what happens when a work goes to another site, said and shown before anything changes. The two
 * pages side by side say more than any number could: sites count their chapters in their own ways (shared/chapter-match.ts),
 * and only a person can see whether it is the same page. When it is not, they name the chapter it goes on with.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { apart } from '../../../shared/apart'
import { presentError } from '../../../shared/errors'
import { isNovel } from '../../../shared/kinds'
import { languageName } from '../../../shared/languages'
import { moveFacts, opensThere, planMove, sameThere, type MoveFacts, type MovePlan, type WorkMove } from '../../../shared/move-work'
import { inSentence, nextUp, pageWords } from '../../../shared/next-up'
import type { SourceInfo, SourceMangaDetails } from '../../../shared/sources'
import type { Library, Progress } from '../../../shared/types'
import { shortName } from '../sites/names'
import { chapterTyped, moveLines, numberTyped, spansOf } from '../sites/move-words'
import { useLibrary } from '../state/library'
import { useMoveToSite } from '../state/move-work'
import { useSourceDownloads } from '../state/source-downloads'
import { sourceName, useSourceList } from '../state/sources'
import { DialogHead, Modal } from './Modal'
import { PagePeek, usePeek, type PeekAt } from './PagePeek'

export interface MoveTarget {
  source: SourceInfo
  work: SourceMangaDetails
}

interface Props {
  /** The page of the work where it is read or followed now. */
  from: string
  /** Null = closed. */
  target: MoveTarget | null
  /** The chapter that is to open there, by its address here, and the page: it did not open in the reader, or `over`, reading goes on from the page of the work. */
  wanted?: { chapterUrl: string; page: number; over?: boolean }
  /** Only have a look, and leave everything as it is. */
  look?: { label: string; run(): void }
  onClose(): void
}

export function MoveDialog({ target, onClose, ...rest }: Props) {
  // It is asked for inside a page as well, and the type of a novel is nothing for a dialog.
  return createPortal((
    <Modal open={!!target} onClose={onClose} labelledBy="move-title" id="move-dialog">
      {target && <Question key={target.work.url} target={target} onClose={onClose} {...rest} />}
    </Modal>
  ), document.body)
}

/** The page read last as Home keeps it (home/open-book-pages.ts), when it is of this very place. */
async function keptPage(seriesId: string, chapterKey: string, file: string, page: number): Promise<string | null> {
  const book = await window.mangaShelf.loadOpenBook(seriesId)
  // More stands behind the page in its key: without the comma page 4 would be page 40 as well.
  return book?.key.startsWith(`${JSON.stringify([2, chapterKey, file, page]).slice(0, -1)},`) ? URL.createObjectURL(new Blob([book.latest as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })) : null
}

/** The language a work is read in on a site; nothing where nobody says it. */
function languageOf(source: SourceInfo | undefined, work?: SourceMangaDetails): string | undefined {
  const code = work?.language ?? work?.chapters.find((chapter) => chapter.language)?.language ?? source?.language
  return code && code !== 'multi' ? languageName(code) : undefined
}

type Place = Pick<Progress, 'chapterKey' | 'page' | 'share'>

function Question({ from, target: { source, work }, wanted, look, onClose }: Props & { target: MoveTarget }) {
  const { library } = useLibrary()
  const { sources } = useSourceList()
  const { jobs } = useSourceDownloads()
  const move = useMoveToSite()
  const [anchor, setAnchor] = useState<WorkMove['anchor']>()
  const [saved, setSaved] = useState<string[]>([])
  const [other, setOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { void window.mangaShelf.savedChapters(from).then((list) => setSaved(list.map((entry) => entry.chapterUrl))).catch(() => {}) }, [from])

  const series = library.series.find((entry) => entry.web?.url === from)
  const follow = library.followed.find((entry) => entry.url === from)
  const request = useMemo((): WorkMove => ({ from, to: work, anchor, saved }), [from, work, anchor, saved])
  const plan = useMemo(() => planMove(library, request), [library, request])
  const facts = useMemo(() => plan && moveFacts(library, plan), [library, plan])
  /** The chapter that is to open in the reader afterwards. */
  const asked = wanted && series?.chapters.find((chapter) => chapter.file === wanted.chapterUrl)
  const open = asked && wanted ? { chapterKey: asked.key, page: wanted.page } : null
  const place = placeOf(library, plan, open)
  const here = shortName(sourceName(sources, series?.web?.sourceId ?? follow?.sourceId ?? ''))
  const there = shortName(source.name)
  const title = series?.title ?? follow?.title ?? work.title

  const left = useRef(false)
  useEffect(() => { left.current = false; return () => { left.current = true } }, [])
  const go = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await move({ move: request, siteName: there, isLeft: () => left.current, ...(open ? { open } : {}), over: wanted?.over })
      // Another question may be open by now.
      if (!left.current) onClose()
    } catch (cause) {
      setError(presentError(cause).message)
      setBusy(false)
    }
  }

  const twin = plan?.twin
  const twinNext = twin && nextUp(twin, library.progress[twin.id], new Set(library.read[twin.id]))
  const language = languageOf(source, work)
  const lines = plan && facts ? moveLines({
    facts, looks: !!series && (!!series.volumeMap?.length || Object.keys(series.customCovers ?? {}).length > 0),
    ...(twin ? { twin: twinNext && twinNext.step !== 'start' ? spokenChapter(twinNext.chapter.label) : null, goesOn: facts.next ? spokenChapter(facts.next.chapter.label) : undefined } : {}),
    language: language !== languageOf(sources.find((entry) => entry.id === series?.web?.sourceId)) ? language : undefined,
    waiting: jobs.filter((job) => job.workUrl === from && job.status !== 'done' && plan.old.chapters.some(({ key, file }) => file === job.chapterUrl && plan.match.same.has(key))).length
  }) : []
  /** Nobody can say which chapter is which: somebody has to. */
  const unsure = plan?.match.unsure === true && !!place
  return (
    <>
      <DialogHead id="move-title" title={title} onClose={onClose} />
      <p className="move-question">{plan ? 'Read' : 'Follow'} it on <b><bdi>{there}</bdi></b> from now on?</p>
      {plan && facts && place && (
        <Pages plan={plan} place={place} here={here} there={there} unsure={unsure}>
          {!other && !unsure && <button type="button" className="link-button" data-testid="move-other" onClick={() => setOther(true)}>Not the same page?</button>}
        </Pages>
      )}
      {plan && place && (other || unsure) && <Shown work={work} there={there} unsure={unsure} near={sameThere(plan, place)?.chapter.url} onShow={(url) => setAnchor({ key: place.chapterKey, url })} />}
      {plan && facts && !unsure && <Note plan={plan} facts={facts} place={place} open={open} />}
      {!unsure && lines.length > 0 && (
        <dl className="move-lines" data-testid="move-lines">
          {lines.map(({ id, term, text }) => <div key={id} data-line={id}><dt>{term}</dt><dd>{text}</dd></div>)}
        </dl>
      )}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="settings-actions">
        {look ? <button type="button" className="reader-control" data-testid="move-look" onClick={() => { onClose(); look.run() }}>{look.label}</button>
          : <button type="button" className="reader-control" onClick={onClose}>Leave it as it is</button>}
        <button type="button" className="button" data-testid="move-accept" data-first-focus={unsure ? undefined : true} disabled={busy || unsure} onClick={() => void go()}>{busy ? 'One moment…' : plan ? 'Read here from now on' : 'Follow it here'}</button>
      </div>
    </>
  )
}

const spokenChapter = (label: string): string => apart(inSentence(label))

/** What opens afterwards, where the page beside the arrow does not say it. A hole in the story is a warning. */
function Note({ plan, facts: { hole, next }, place, open }: { plan: MovePlan; facts: MoveFacts; place: Place | null; open: Place | null }) {
  const nameOf = ({ chapterKey }: Place): string => apart(plan.old.chapters.find((chapter) => chapter.key === chapterKey)!.label)
  if (open) {
    const opens = opensThere(plan, open)
    if (!opens?.same) return <p className="move-hole" role="alert" data-testid="move-hole">{nameOf(open)} is not there{opens ? `: ${spokenChapter(opens.chapter.label)} opens` : ' yet'}.</p>
    return open.chapterKey === place?.chapterKey ? null : <p className="dialog-note" data-testid="move-next">{apart(opens.chapter.label)} opens there.</p>
  }
  if (hole) return (
    <p className="move-hole" role="alert" data-testid="move-hole">
      {hole.from === hole.to ? `Chapter ${hole.from} is` : `Chapters ${hole.from} to ${hole.to} are`} missing there: reading goes on with {spokenChapter(next!.chapter.label)}.
    </p>
  )
  if (!place) return null
  if (isMissing(plan, place)) return <p className="dialog-note" data-testid="move-waits">{nameOf(place)} is not there{next?.step === 'next' ? ': reading goes on with the one after it' : '. Your place waits for it'}.</p>
  return next?.step === 'next' ? <p className="dialog-note" data-testid="move-next">{apart(next.chapter.label)} is next there.</p> : null
}

/** The other site does not have the chapter of this place, and it is not saved here either. */
const isMissing = (plan: MovePlan, place: Place): boolean => !sameThere(plan, place) && !plan.series.chapters.some((entry) => entry.key === place.chapterKey)

/**
 * Where somebody is: the place that is kept, for that page was seen and can be known again; else the chapter that would
 * not open. Null for a work that was not begun, or whose place waits already.
 */
function placeOf(library: Library, plan: MovePlan | null, open: Place | null): Place | null {
  const place = plan && library.progress[plan.old.id]
  return place && plan.old.chapters.some((chapter) => chapter.key === place.chapterKey) ? place : open
}

/** The page where reading stopped, and the one where it goes on. */
function Pages({ plan, place, here, there, unsure, children }: { plan: MovePlan; place: Place; here: string; there: string; unsure: boolean; children: ReactNode }) {
  const { old, series, move: { to } } = plan
  const novel = isNovel(old)
  const chapter = old.chapters.find((entry) => entry.key === place.chapterKey)!
  const target = sameThere(plan, place)
  /** Not there: reading goes on with the chapter after it. */
  const waiting = isMissing(plan, place)
  const after = waiting && !unsure ? nextUp(series, { ...place, variant: null, updatedAt: 0 }, new Set()) : null
  const goes = target ? { url: target.chapter.url, name: labelIn(plan, target.key), at: (pages: number) => target.at(pages || undefined) }
    : after && after.step === 'next' ? { url: after.chapter.file, name: after.chapter.label, at: () => ({ page: 1 }) }
    : !waiting ? { url: chapter.file, name: chapter.label, at: () => place } : null
  const before: PeekAt = { sourceId: old.web!.sourceId, chapterUrl: chapter.file, novel, spot: () => place, kept: () => keptPage(old.id, chapter.key, chapter.file, place.page) }
  const mine = usePeek(before)!
  // The page there goes by how many there are on either side: one more in front, and 8 here is 7 there. Of a chapter read long ago nobody noted it.
  const { setChapterMeta } = useLibrary()
  const count = chapter.pageCount === undefined && mine.state === 'there' ? mine.pages : undefined
  useEffect(() => { if (count) setChapterMeta(old.id, chapter.key, null, { pageCount: count }) }, [count]) // eslint-disable-line react-hooks/exhaustive-deps
  const theirs = usePeek(goes && !unsure ? { sourceId: to.sourceId, chapterUrl: goes.url, novel, spot: goes.at } : null)
  const words = (spot: { page: number; share?: number }, pages?: number): string => pageWords({ chapter, variant: null, ...spot }, pages ?? chapter.pageCount)
  return (
    <div className="move-pages">
      <PagePeek peek={mine} site={`Now on ${here}`} name={chapter.label} testId="peek-here"><span>{words(place, mine.state === 'there' ? mine.pages : undefined)}</span></PagePeek>
      <span className="move-arrow" aria-hidden="true">&#8594;</span>
      {theirs && goes ? (
        <PagePeek peek={theirs} site={`Then on ${there}`} name={goes.name} testId="peek-there">
          {theirs.state === 'there' && <span>{words(theirs, theirs.pages)}</span>}
          {theirs.state === 'failed' && <span>It did not open just now</span>}
          {children}
        </PagePeek>
      ) : (
        <div className="peek">
          <span className="peek-page"><span className="peek-none">{unsure ? `${there} counts its chapters in another way.` : `${there} has nothing after it yet.`}</span></span>
        </div>
      )}
    </div>
  )
}

const labelIn = ({ series }: MovePlan, key: string): string => series.chapters.find((chapter) => chapter.key === key)!.label

/** Somebody says which chapter it is on the other site. */
function Shown({ work: { chapters }, there, unsure, near, onShow }: { work: SourceMangaDetails; there: string; unsure: boolean; near: string | undefined; onShow(url: string): void }) {
  const [text, setText] = useState('')
  const typed = numberTyped(text)
  const missing = !Number.isNaN(typed) && !chapterTyped(chapters, typed)
  useEffect(() => {
    // Wait for the end of the number: "1", "12" and "120" are three chapters.
    const chapter = chapterTyped(chapters, typed, near)
    if (!chapter) return
    const timer = window.setTimeout(() => onShow(chapter.url), 500)
    return () => window.clearTimeout(timer)
  }, [typed, chapters]) // eslint-disable-line react-hooks/exhaustive-deps
  const numbers = chapters.filter((chapter) => !chapter.locked).map((chapter) => ({ number: chapter.number ?? Number.NaN, label: chapter.title })).reverse()
  return (
    <label className="move-shown">
      <span>Which chapter is this on <bdi>{there}</bdi>?{unsure && ` It has ${spansOf(numbers)}.`}</span>
      <span className="field"><input type="text" inputMode="decimal" value={text} placeholder="Chapter number" data-testid="move-chapter" autoFocus data-first-focus={unsure || undefined} onChange={(event) => setText(event.target.value)} /></span>
      {missing && <span className="micro" role="status">{there} has no chapter {text.trim()}.</span>}
    </label>
  )
}
