/**
 * A work goes to another site: the library, the chapters saved on this computer, the ones that wait to be downloaded, a
 * reminder and the pages on the way back all follow, in an order in which nothing can fall between two of them. The notice
 * has an Undo. Later on the way back is the same one: the former site is remembered with the work (WebOrigin.before).
 */
import { useCallback, useRef } from 'react'
import { apart } from '../../../shared/apart'
import { presentError } from '../../../shared/errors'
import { opensThere, planMove, targetOf, type MovePlan, type WorkMove } from '../../../shared/move-work'
import { nextUp } from '../../../shared/next-up'
import type { SourceDownloadJobState, SourceId } from '../../../shared/sources'
import type { Library, Series } from '../../../shared/types'
import { siteChapters } from '../../../shared/web-series'
import { showNotice } from '../components/Notices'
import { readChapter } from '../novel/texts'
import { downloadRequests } from '../sites/download-choices'
import { sayLastWords } from './last-words'
import { useLibrary } from './library'
import { routeAfterMove } from './move-routes'
import { useNav, type Route } from './nav'
import { readRoute } from './web-library'

/** So many chapters with bookmarks are asked for how many pages they have, and no longer than this. */
const MOST_ASKED = 12
const PATIENCE_MS = 10_000
/** A download that is stopped lets go of its chapter within this time. */
const STOPS_MS = 3_000

export interface SiteMove {
  move: WorkMove
  /** What the other site is called. */
  siteName: string
  /** A chapter that did not open in the reader, and the page that was wanted: reading goes on there. */
  open?: { chapterKey: string; page: number }
  /** Reading goes on from the page of the work: the reader opens over it, at that chapter or at the one that comes next there. */
  over?: boolean
  /** The question was closed: nobody waits for it any more. */
  isLeft?(): boolean
}

/** How many pages a chapter of a site has, or paragraphs; null when it does not say. */
async function pagesOn(sourceId: SourceId, chapterUrl: string, novel: boolean): Promise<number | null> {
  if (novel) return readChapter({ from: 'site', sourceId, url: chapterUrl }, '').then((laid) => laid.paragraphs.length, () => null)
  const reply = await window.mangaShelf.sourceChapterPages(sourceId, chapterUrl).catch(() => null)
  return reply?.ok && reply.value.images.length ? reply.value.images.length : null
}

/** The chapters there with the place or a bookmark, counted one after another. */
async function counted(library: Library, plan: MovePlan): Promise<Record<string, number>> {
  const { old, move } = plan
  const pages: Record<string, number> = { ...move.pages }
  const spots = [...(library.progress[old.id] ? [library.progress[old.id]] : []), ...(library.bookmarks[old.id] ?? [])]
  const wanted = [...new Set(spots.flatMap((spot) => targetOf(plan, spot)?.chapter.url ?? []))].filter((url) => !pages[url]).slice(0, MOST_ASKED)
  const until = Date.now() + PATIENCE_MS
  for (const url of wanted) {
    const left = until - Date.now()
    if (left <= 0) break
    const count = await Promise.race([pagesOn(move.to.sourceId, url, move.to.kind === 'novel'), new Promise<null>((done) => { window.setTimeout(() => done(null), left) })])
    if (count) pages[url] = count
  }
  return pages
}

const waits = (job: SourceDownloadJobState): boolean => job.status !== 'done'

/** Takes what waits of this work out of the queue. Answers with it once nothing of it is being written any more. */
async function stopDownloads(workUrl: string): Promise<SourceDownloadJobState[]> {
  const mine = async (): Promise<SourceDownloadJobState[]> => (await window.mangaShelf.listSourceDownloads()).filter((job) => job.workUrl === workUrl && waits(job))
  const jobs = await mine()
  if (!jobs.length) return jobs
  await window.mangaShelf.cancelSourceDownloads(jobs.map((job) => job.id))
  for (const end = Date.now() + STOPS_MS; Date.now() < end && (await mine()).length;) await new Promise((done) => { window.setTimeout(done, 50) })
  return jobs
}

/** Address here, address there: every saved chapter, and of a novel all that are the same, for what was translated of them. */
function pairsOf({ old, match, move }: MovePlan, saved: readonly string[]): [string, string][] {
  const isSaved = new Set(saved)
  const all = [...old.chapters, ...(old.away ?? [])].flatMap(({ key, file }): [string, string][] => {
    const there = match.same.get(key)?.url
    return isSaved.delete(file) ? [[file, there ?? file]] : move.to.kind === 'novel' && there ? [[file, there]] : []
  })
  return [...all, ...[...isSaved].map((file): [string, string] => [file, file])]
}

/** A reminder looks for new chapters on the site the work is read on. */
async function remindAt(from: string, to: string): Promise<void> {
  const reminders = (await window.mangaShelf.getReminders()).filter((reminder) => reminder.site === from)
  if (reminders.length) await window.mangaShelf.keepReminders(reminders.map((reminder) => ({ ...reminder, site: to })))
}

/** What waited for the old site waits for it again, in the same order, and by the names its site gives the chapters. */
async function queueAgain({ title, web, workKind, chapters }: Series, jobs: readonly SourceDownloadJobState[]): Promise<void> {
  if (!jobs.length) return
  const work = { sourceId: web!.sourceId, url: web!.url, title: jobs[0].seriesTitle || title, ...(workKind?.kind === 'novel' ? { kind: 'novel' as const } : {}), chapters: siteChapters({ chapters }) }
  const known = new Map(work.chapters.map((chapter) => [chapter.url, chapter]))
  const waited = jobs.flatMap((job) => { const chapter = known.get(job.chapterUrl); return chapter ? [{ ...chapter, title: job.chapterTitle }] : [] })
  await window.mangaShelf.downloadSourceChapters(downloadRequests(work, waited, jobs.some((job) => job.joins)))
}

const savedOf = async (workUrl: string): Promise<string[]> => (await window.mangaShelf.savedChapters(workUrl)).map((entry) => entry.chapterUrl)

/** Reads or follows a work on another site from now on. Fails without having changed anything the person would miss. */
export function useMoveToSite(): (request: SiteMove) => Promise<void> {
  const { library, moveWork, seriesById } = useLibrary()
  const { rewrite, replace, navigate } = useNav()
  const latest = useRef(library)
  latest.current = library

  return useCallback(async ({ move, siteName, open, over, isLeft }) => {
    const { from, to } = move
    const site = window.mangaShelf
    // A reader keeps its place when it is left, and that place is of the pages here.
    sayLastWords()
    const first = planMove(latest.current, move)
    if (!first && latest.current.series.some((series) => series.web?.url === from)) throw new Error('This series can’t be read there.')
    const pages = first ? await counted(latest.current, first) : {}
    // Until here nothing was changed.
    if (isLeft?.()) return
    // Nothing is saved for the old address any more from here on. Of a work that is only followed nobody could say which of its chapters are which there: they come from here still.
    const jobs = first ? await stopDownloads(from) : []
    const [saved, theirs] = await Promise.all([savedOf(from), savedOf(to.url)])
    const whole: WorkMove = { ...move, pages, saved }
    // Looked at again: the site may have answered meanwhile, with chapters that were not there before.
    const plan = planMove(latest.current, whole)
    const title = plan?.old.title ?? latest.current.followed.find((entry) => entry.url === from)?.title ?? to.title
    const novel = to.kind === 'novel' ? { novel: true as const } : {}
    const there = { sourceId: to.sourceId, url: to.url }
    const here = plan && { sourceId: plan.old.web!.sourceId, url: from }
    const byFile = new Map([...(plan?.old.chapters ?? []), ...(plan?.old.away ?? [])].map((chapter) => [chapter.file, chapter]))
    const same = (file: string) => { const chapter = byFile.get(file); return chapter && plan!.match.same.get(chapter.key) }
    const wanted = jobs.flatMap((job) => same(job.chapterUrl) ?? [])
    const joins = jobs.some((job) => job.joins)
    try {
      if (here) await site.moveSavedChapters({ from: here, to: there, ...novel, chapters: pairsOf(plan, saved) })
    } catch (error) {
      await queueAgain(plan!.old, jobs).catch(() => {})
      throw error
    }

    const takeBack = moveWork(whole)
    const urls = new Map([...byFile.keys()].flatMap((file) => { const other = same(file); return other ? [[file, other.url]] : [] }))
    const routes = { from, to: there, ...(plan?.twin ? { twin: plan.twin.id, id: plan.old.id } : {}) }
    rewrite((route) => routeAfterMove(route, routes, urls) as Route)
    const opens = plan && open && opensThere(plan, open, pages)
    if (open && !over) replace(opens ? readRoute(plan!.series, opens.chapter.key, opens.page, null) : { name: 'source-manga', ...there })
    else if (opens) navigate(readRoute(plan!.series, opens.chapter.key, opens.page, null))
    else if (plan && over && !open) {
      const next = nextUp(plan.series, placeThere(latest.current, plan), new Set(latest.current.read[plan.old.id]))
      if (next && next.step !== 'done') navigate(readRoute(plan.series, next.chapter.key, next.page, next.variant))
    }
    if (wanted.length) void site.downloadSourceChapters(downloadRequests({ ...to, title: jobs[0].seriesTitle }, wanted, joins)).catch((error) => console.error('The downloads could not go along', error))
    void remindAt(from, to.url).catch((error) => console.error('The reminder could not go along', error))

    const undo = async (): Promise<void> => {
      // Its own notice takes back what came after this move.
      if (plan && seriesById(plan.old.id)?.web?.url !== to.url) return showNotice(`“${title}” is not read on ${apart(siteName)} any more.`)
      sayLastWords()
      const asked = new Set(wanted.map((chapter) => chapter.url))
      const since = (await site.listSourceDownloads()).filter((job) => job.workUrl === to.url && waits(job) && asked.has(job.chapterUrl))
      if (since.length) await site.cancelSourceDownloads(since.map((job) => job.id))
      const back = new Map([...urls].map(([file, url]) => [url, file]))
      const other = new Set(theirs)
      // What was saved there since belongs to the work as well.
      const own = (await savedOf(to.url)).filter((url) => !other.has(url))
      if (here) await site.moveSavedChapters({ from: there, to: here, ...novel, chapters: to.kind === 'novel' ? [...new Set([...own, ...back.keys()])].map((url) => [url, back.get(url) ?? url]) : own.map((url) => [url, back.get(url) ?? url]) })
      takeBack()
      if (here) rewrite((route) => routeAfterMove(route, { from: to.url, to: here }, back) as Route)
      if (plan) await queueAgain(plan.old, jobs)
      await remindAt(to.url, from)
    }
    showNotice(plan ? `“${title}” is read on ${apart(siteName)} from now on.` : `“${title}” is followed on ${apart(siteName)} from now on.`, [
      { label: 'Undo', run: () => void undo().catch((error) => showNotice(presentError(error).message)) }
    ])
  }, [moveWork, seriesById, rewrite, replace, navigate])
}

/** The place of a work as it will be there. */
const placeThere = (library: Library, plan: MovePlan): Library['progress'][string] | undefined => {
  const place = library.progress[plan.old.id], target = place && targetOf(plan, place)
  return target ? { ...place, chapterKey: target.key, ...target.at(undefined) } : place
}

