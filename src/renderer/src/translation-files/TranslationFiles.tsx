/** Opens translation files, and asks which chapters go into one. It is there once (TranslationWindow.tsx); wishes.ts brings it what is asked for. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { apart } from '../../../shared/apart'
import { languageOf } from '../../../shared/languages/index'
import type { SourceInfo } from '../../../shared/sources'
import type { TranslationFile } from '../../../shared/translation-file'
import { asWrittenHere, isPageOf, siteAddress } from '../../../shared/translation-fit'
import type { Library } from '../../../shared/types'
import { DialogHead, Modal } from '../components/Modal'
import { showNotice } from '../components/Notices'
import { friendlyMessage } from '../pdf/sources'
import { useLibrary } from '../state/library'
import { isReading, useNav, type Route } from '../state/nav'
import { useSourceList } from '../state/sources'
import { readRoute } from '../state/web-library'
import { ChooseChapters } from './ChooseChapters'
import { compare, type Addition, type Compared, type Misfit, type Work } from './compare'
import { isClash, keep, weigh } from './keep'
import { look } from './look'
import { undoAction } from './menu'
import { Clash, Looking, Problem, Result, WhichWork, type Step } from './TranslationSteps'
import { onWish, type Wish } from './wishes'
import { openHere } from './work'
import { chaptersAdded, type LeftAlone } from './words'

/** To the first of these chapters, and in it to the page where reading stopped; null when it is open already. */
function wayTo({ site }: TranslationFile, added: readonly Addition[], sources: readonly SourceInfo[], progress: Library['progress']): Route | null {
  const open = openHere()?.chapter
  const targets = added.flatMap((addition) => addition.targets)
  if (open && targets.some(({ chapter, key }) => (chapter ? chapter.key === open.key && chapter.file === open.file : key.kind === 'pages' && key.sourceUrl === open.file))) return null
  const [target] = targets
  if (target?.work?.id && target.chapter) {
    const place = progress[target.work.id]
    return readRoute(target.work, target.chapter.key, place?.chapterKey === target.chapter.key ? place.page : 1, target.variant)
  }
  // The address stands in a file of somebody else: it only counts when it leads to that site.
  const base = site && sources.find(({ id }) => id === site.id)?.baseUrl
  if (!target || !site || !base || !isPageOf(site.url, base)) return null
  if (target.key.kind === 'text' || !isPageOf(target.key.sourceUrl, base)) return { name: 'source-manga', sourceId: site.id, url: site.url }
  return { name: 'source-reader', sourceId: site.id, mangaUrl: site.url, chapterUrl: target.key.sourceUrl, page: 1 }
}

/** A look that is over sooner needs no window that says so. */
const SHOW_LOOK_MS = 400
const nap = (ms: number): Promise<void> => new Promise((done) => { window.setTimeout(done, ms) })

/** So long the window for adding needs at most to open after files were dropped. */
const ADDING_OPENS_MS = 500

const READER_TRIES = 20

/** `adding`: chapters are being put on the shelf. A translation that came with them waits for that. */
export function TranslationFiles({ adding }: { adding: boolean }) {
  const actions = useLibrary()
  const { navigate, entry: { route } } = useNav()
  const { sources, loading } = useSourceList()
  const [step, showStep] = useState<Step | null>(null)
  const latest = useRef({ actions, sources, loading, navigate, adding, route })
  latest.current = { actions, sources, loading, navigate, adding, route }
  /** Counts what was asked for: whoever closes the window during a look has changed their mind. */
  const turn = useRef(0)
  /** Several files can be dropped at once. They come one after the other, each when the window is free again. */
  const line = useRef<{ last: Promise<void>; isOpen: boolean; free?(): void }>({ last: Promise.resolve(), isOpen: false })
  const setStep = useCallback((next: Step | null): void => {
    line.current.isOpen = next !== null
    showStep(next)
    if (!next) line.current.free?.()
  }, [])
  const close = useCallback(() => { turn.current++; setStep(null) }, [setStep])

  const finish = useCallback(async (file: TranslationFile, additions: Addition[], misfits: Misfit[], replace: boolean): Promise<void> => {
    const { added, busy, undo } = await keep(file, additions, replace, latest.current.actions)
    const leftAlone: LeftAlone[] = [...misfits, ...busy.map((chapter) => ({ chapter, why: 'busy' as const }))]
    if (leftAlone.length) { setStep({ at: 'result', file, added, leftAlone, undo }); return }
    setStep(null)
    const title = apart(added[0]?.targets[0].work?.title ?? file.title) || 'Translation'
    const language = file.language === 'ar' ? '' : `This is a translation into ${languageOf(file.language).name}. `
    if (!added.length) { showNotice(`${language}${title}: you have this translation already.`); return }
    const way = wayTo(file, added, latest.current.sources, latest.current.actions.library.progress)
    showNotice(`${language}${title}: ${chaptersAdded(added, file.language)}`, [undoAction(undo), ...(way ? [{ label: 'Read', run: () => latest.current.navigate(way) }] : [])])
  }, [setStep])

  /** `at`: the work somebody said it is for. */
  const take = useCallback(async (given: TranslationFile, at: Work | undefined): Promise<void> => {
    const mine = ++turn.current
    const isWanted = (): boolean => mine === turn.current
    // A file can be given right at the start, before the library is here.
    while (!latest.current.actions.ready || latest.current.loading) await nap(50)
    const { actions: { library }, sources: sites } = latest.current
    const file = asWrittenHere(given, sites)
    let done = 0
    let shown = false
    const timer = window.setTimeout(() => { shown = true; if (isWanted()) setStep({ at: 'looking', file, done }) }, SHOW_LOOK_MS)
    let compared: Compared
    try {
      const works = at && !library.series.includes(at) ? [...library.series, at] : library.series
      compared = await compare(file, { works, sites: new Set(sites.map(({ id }) => id)), at }, look, (now) => {
        done = now
        if (shown && isWanted()) setStep({ at: 'looking', file, done })
        return isWanted()
      })
    } finally {
      window.clearTimeout(timer)
    }
    if (!isWanted()) return
    if (!compared.fits.length && !compared.works.length) {
      setStep({ at: 'work', file, unknownSite: file.site && !sites.some(({ id }) => id === file.site!.id) ? siteAddress(file.site.url) : '' })
      return
    }
    const additions = await weigh(compared.fits)
    if (!isWanted()) return
    if (additions.some(isClash)) setStep({ at: 'clash', file, additions, misfits: compared.misfits })
    else await finish(file, additions, compared.misfits, false)
  }, [finish, setStep])

  const answer = useCallback(async (wish: Wish): Promise<void> => {
    if ('from' in wish) { turn.current++; setStep({ at: 'choose', work: wish.from, translated: wish.translated }); return }
    if (wish.withOthers) {
      await nap(ADDING_OPENS_MS)
      while (latest.current.adding) await nap(ADDING_OPENS_MS)
      // They may be on their way into a reader: then it is for the chapter there.
      for (let tries = 0; tries < READER_TRIES && isReading(latest.current.route) && !openHere(); tries++) await nap(ADDING_OPENS_MS)
    }
    const at = wish.at ?? openHere()?.work
    const read = await window.mangaShelf.openTranslationFile(wish.path)
    if (!read) return
    if (read.ok) await take(read.file, at)
    else { turn.current++; setStep({ at: 'problem', problem: read.problem }) }
  }, [take, setStep])
  const failed = useCallback((error: unknown): void => setStep({ at: 'problem', problem: friendlyMessage(error) }), [setStep])
  useEffect(() => onWish((wish) => {
    const { current } = line
    current.last = current.last
      .then(() => (current.isOpen ? new Promise<void>((resolve) => { current.free = resolve }) : undefined))
      .then(() => answer(wish)).catch(failed)
  }), [answer, failed])

  const act = (work: Promise<void>): void => { work.catch(failed) }
  const title = !step ? '' : step.at === 'choose' ? 'Save translations' : (step.at !== 'problem' && apart(step.file.title)) || 'Open translation'
  const goTo = (way: Route): void => { close(); navigate(way) }
  return (
    <Modal open={step !== null} onClose={close} labelledBy="translation-file-title" id="translation-file-dialog">
      <DialogHead id="translation-file-title" title={title} onClose={close} />
      {step && step.at !== 'choose' && step.at !== 'problem' && step.file.language !== 'ar' && (
        <p className="micro" data-testid="translation-file-language">This is a translation into {languageOf(step.file.language).name}.</p>
      )}
      {step?.at === 'looking' && <Looking {...step} />}
      {step?.at === 'problem' && <Problem {...step} onUpdate={() => goTo({ name: 'settings', section: 'updates' })} onClose={close} />}
      {step?.at === 'work' && <WhichWork {...step} works={actions.library.series} onChoose={(work) => act(take(step.file, work))} onSites={() => goTo({ name: 'sources' })} onClose={close} />}
      {step?.at === 'clash' && <Clash {...step} onChoose={(replace) => act(finish(step.file, step.additions, step.misfits, replace))} />}
      {step?.at === 'result' && <Result {...step} way={wayTo(step.file, step.added, sources, actions.library.progress)} onRead={goTo} onUndo={() => { undoAction(step.undo).run(); close() }} onClose={close} />}
      {step?.at === 'choose' && <ChooseChapters work={step.work} translated={step.translated} onDone={close} />}
    </Modal>
  )
}
