import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Chapter, Series } from '../../../shared/types'
import { normalizeTitle, type LookupResult, type OnlineSearch, type VolumeMapSource } from '../../../shared/online'
import { knownVolumeMap } from '../../../shared/known-series'
import type { SplitOnSite } from '../../../shared/volume-lists'
import { nameMatches, wholeChapterCount } from '../../../shared/auto-lookup'
import { parseVolumeMap, seriesVolumes } from '../../../shared/volumes'
import { lookupTitle } from '../../../shared/web-series'
import { shortName } from '../sites/names'
import { hasBackend } from '../state/library'
import { useSourceList } from '../state/sources'
import { plural } from './common'

export interface OnlineApply {
  /** undefined = keep the current split. */
  volumeMap?: number[]
  /** Where the applied split came from ('manual' after an edit). */
  volumeMapSource?: VolumeMapSource
  /** volume (as a string) → stored cover file name. */
  covers: Record<string, string>
  failedCovers: number
  /** What the work is called online, when that is not its title: by this name it is found the next time, too. */
  name?: string
}

interface Props {
  mode: 'add' | 'series'
  title: string
  chapters: Pick<Chapter, 'key' | 'number'>[]
  /** The split used when "Use this volume split" is off (folder default or the series' current map). */
  currentMap: number[] | null
  /** A built-in split for this series, preferred over Wikipedia when they differ. */
  knownMap: number[] | null
  /** Prefix for stored cover file names (the series id, or a temporary one while adding). */
  coverPrefix: string
  /** Names used to find the work on the sites that know its volumes. */
  folderName?: string
  aliases?: string[]
  anilistId?: number | null
  /** Set for a work read from a site: its volumes follow the chapter numbers. */
  web?: Series['web']
  /** Volumes that have a cover of their own already. Only a cover that is chosen here takes its place. */
  covered?: readonly number[]
  onApply(result: OnlineApply): void
  /** Without what is offered here. `nothing`: there was nothing to take; `name` as in OnlineApply. */
  onSkip(nothing: boolean, name?: string): void
  onBack?(): void
}

type Phase = 'searching' | 'review' | 'downloading'

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0)

const call = async <T,>(work: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await work()
  } catch (error) {
    console.error('Online lookup call failed', error)
    return fallback
  }
}
const failed = <T,>(): LookupResult<T> => ({ ok: false, error: 'server', message: 'Something went wrong while looking online. Try again.' })

/**
 * Review panel for "smart add": cover candidates from ComicVine, the chapter split
 * from Wikipedia, both optional. Nothing is applied until the user confirms.
 */
export function OnlineReview({ mode, title: called, chapters, currentMap, knownMap: builtIn, coverPrefix, folderName, aliases, anilistId, web, covered = [], onApply, onSkip, onBack }: Props) {
  // Nobody online knows "[Group] Monster (1994)".
  const [title, setTitle] = useState(() => lookupTitle({ title: called }))
  /** What stands in the field: the name it was found under, or one that somebody types. */
  const [name, setName] = useState(title)
  /** The name it goes by online, when it was found under another one or somebody typed it. */
  const [foundAs, setFoundAs] = useState<string>()
  const [phase, setPhase] = useState<Phase>('searching')
  const [filling, setFilling] = useState(false)
  const [search, setSearch] = useState<OnlineSearch | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [volumes, setVolumes] = useState<Record<number, LookupResult<number[]> | 'loading'>>({})
  const [splitText, setSplitText] = useState('')
  const [splitNote, setSplitNote] = useState('')
  const [splitSource, setSplitSource] = useState<VolumeMapSource | null>(null)
  /** One of one's own sites can be asked for volumes and their covers. */
  const knowsVolumes = useSourceList().sources.some(({ volumes }) => volumes)
  const [siteSplit, setSiteSplit] = useState<SplitOnSite | null>(null)
  const [lookingUpSplit, setLookingUpSplit] = useState(false)
  const [useCovers, setUseCovers] = useState(false)
  const [useSplit, setUseSplit] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const job = useRef<string | null>(null)
  const mounted = useRef(true)
  const splitTouched = useRef(false)
  const volumesRef = useRef<Record<number, LookupResult<number[]> | 'loading'>>({})
  const selectedRef = useRef<number | null>(null)
  const setVolumeEntry = (id: number, value: LookupResult<number[]> | 'loading') => {
    volumesRef.current = { ...volumesRef.current, [id]: value }
    setVolumes(volumesRef.current)
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // Closing the dialog mid-download cancels it; downloaded files are removed by the main process.
      if (job.current) window.mangaShelf.cancelDownload(job.current)
    }
  }, [])

  const loadVolumes = useCallback(async (id: number) => {
    setVolumeEntry(id, 'loading')
    const result = await call(() => window.mangaShelf.listOnlineVolumes(id), failed<number[]>())
    if (!mounted.current) return
    setVolumeEntry(id, result)
    if (selectedRef.current === id) setUseCovers(result.ok)
  }, [])

  const choose = useCallback((id: number) => {
    setSelected(id)
    selectedRef.current = id
    setError('')
    setMessage('')
    const entry = volumesRef.current[id]
    if (!entry || (entry !== 'loading' && !entry.ok)) void loadVolumes(id)
    else setUseCovers(entry !== 'loading')
  }, [loadVolumes])

  const runSearch = useCallback(async (wanted = title) => {
    setPhase('searching')
    setTitle(wanted)
    setError('')
    setMessage('')
    volumesRef.current = {}
    setVolumes({})
    setSelected(null)
    selectedRef.current = null
    splitTouched.current = false
    setSiteSplit(null)
    setLookingUpSplit(false)
    const empty: OnlineSearch = { hasKey: false, candidates: null, split: failed() }
    const result = await call(() => window.mangaShelf.searchOnline(wanted), empty)
    if (!mounted.current) return
    const online = result.name ?? wanted
    const knownMap = builtIn ?? knownVolumeMap(online)
    setSearch(result)
    setName(online)
    setFoundAs(normalizeTitle(online) === normalizeTitle(called) ? undefined : online)
    const list = result.split.ok ? result.split.value : null
    const wiki = list?.volumeMap ?? null
    const wholeChapters = wholeChapterCount(chapters.map((chapter) => chapter.number))
    const wikiConfident = !!wiki && sum(wiki) === wholeChapters
    // A spin-off is found on the page of its parent: that list is shown, but taken only by choice.
    const foreign = !!list && !knownMap && !wikiConfident && !list.names.some((name) => nameMatches(name, online, folderName ?? '', ...(aliases ?? [])))
    // A built-in split wins over Wikipedia when they disagree (Wikipedia numbering can differ from
    // the printed volumes). Without a Wikipedia answer nothing is prefilled: the current split stays.
    const prefill = wiki ? knownMap ?? wiki : null
    setSplitText(prefill?.join(', ') ?? '')
    setUseSplit(!!prefill && !foreign)
    setSplitSource(prefill ? (knownMap ? 'known' : 'wikipedia') : null)
    setSplitNote(foreign ? 'This list has another name. Tick the box only if it is the right work.' : '')
    setUseCovers(false)
    setPhase('review')
    if (result.candidates?.ok && result.candidates.value[0]) choose(result.candidates.value[0].id)

    // Wikipedia counts only when its chapter total matches the folder; otherwise ask
    // the sites that know volumes: they have long series that still go on as well.
    if (!knownMap && !wikiConfident && chapters.length && hasBackend()) {
      setLookingUpSplit(true)
      const found = await call(() => window.mangaShelf.findVolumeSplit({
        title: wanted,
        ...(folderName ? { folderName } : {}),
        ...(aliases?.length ? { aliases } : {}),
        ...(anilistId ? { anilistId } : {}),
        chapterNumbers: chapters.map((chapter) => chapter.number)
      }), failed<SplitOnSite | null>())
      if (!mounted.current) return
      setLookingUpSplit(false)
      if (found.ok && found.value) {
        setSiteSplit(found.value)
        if (!splitTouched.current) {
          setSplitText(found.value.volumeMap.join(', '))
          setUseSplit(true)
          setSplitSource('site')
          setSplitNote('')
        }
      }
    }
  }, [title, called, chapters, builtIn, choose, folderName, aliases, anilistId])

  useEffect(() => {
    void runSearch()
    // Search once per opening; "Try again" searches again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (phase !== 'downloading') return
    return window.mangaShelf.onDownloadProgress((p) => {
      if (p.jobId === job.current) setProgress({ done: p.done, total: p.total })
    })
  }, [phase])

  // The split the series will have, to know which volumes exist.
  const parsedSplit = useMemo((): { map: number[] | null; error: string } => {
    try {
      return { map: parseVolumeMap(splitText), error: '' }
    } catch (cause) {
      return { map: null, error: cause instanceof Error ? cause.message : String(cause) }
    }
  }, [splitText])
  const effectiveMap = useSplit && parsedSplit.map ? parsedSplit.map : currentMap
  const volumeCount = useMemo(() => seriesVolumes({ chapters: chapters as Chapter[], web }, effectiveMap).length, [chapters, effectiveMap, web])
  const wholeChapters = useMemo(() => chapters.filter((c) => Number.isInteger(c.number)).length, [chapters])

  const candidates = search?.candidates?.ok ? search.candidates.value : []
  const selectedVolumes = selected !== null ? volumes[selected] : undefined
  const coverVolumes = selectedVolumes && selectedVolumes !== 'loading' && selectedVolumes.ok
    ? selectedVolumes.value.filter((v) => v <= volumeCount)
    : []
  const coversReady = useCovers && coverVolumes.length > 0
  const splitReady = useSplit && !!parsedSplit.map && !parsedSplit.error
  const canApply = coversReady || splitReady
  const busy = phase !== 'review' || filling

  const apply = async () => {
    if (busy) return
    if (useSplit && parsedSplit.error) { setError(parsedSplit.error); return }
    setError('')
    setMessage('')
    const volumeMap = splitReady ? parsedSplit.map! : undefined
    const volumeMapSource = volumeMap ? splitSource ?? 'manual' : undefined
    const volumeNumbers = seriesVolumes({ chapters: chapters as Chapter[], web }, volumeMap ?? currentMap).map((volume) => volume.number)
    let covers: Record<string, string> = {}
    let failedCovers = 0
    if (coversReady && selected !== null) {
      const jobId = crypto.randomUUID()
      job.current = jobId
      setProgress({ done: 0, total: coverVolumes.length })
      setPhase('downloading')
      const result = await call(() => window.mangaShelf.downloadCovers(jobId, selected, coverPrefix, coverVolumes), failed())
      if (job.current === jobId) job.current = null
      if (!mounted.current) return
      setPhase('review')
      setProgress(null)
      if (!result.ok) {
        if (result.error === 'cancelled') setMessage(result.message)
        else setError(result.message)
        return
      }
      covers = result.value.covers
      failedCovers = result.value.failed
    }
    // The sites fill the volumes ComicVine did not cover (often every volume after 1).
    const missing = volumeNumbers.filter((volume) => !(String(volume) in covers) && !covered.includes(volume))
    if (missing.length) {
      setFilling(true)
      setMessage('Looking for the missing covers\u2026')
      const extra = await call(() => window.mangaShelf.findMissingCovers({
        seriesId: coverPrefix,
        title,
        ...(folderName ? { folderName } : {}),
        ...(aliases?.length ? { aliases } : {}),
        ...(anilistId ? { anilistId } : {}),
        volumes: missing
      }), failed())
      setFilling(false)
      if (!mounted.current) return
      setMessage('')
      if (extra.ok) covers = { ...covers, ...extra.value.covers }
    }
    onApply({ volumeMap, volumeMapSource, covers, failedCovers, ...(foundAs ? { name: foundAs } : {}) })
  }

  const cancel = () => {
    if (job.current) window.mangaShelf.cancelDownload(job.current)
  }

  const nothingFound = phase === 'review' && !canApply
  /** Not even something that could be ticked, and nobody was out of reach. */
  const unknown = nothingFound && !lookingUpSplit && !candidates.length && !siteSplit && !!search?.split.ok && !search.split.value
  const skipLabel = mode === 'add' ? (nothingFound ? 'Add to library' : 'Add without online info') : 'Close'
  const applyLabel = mode === 'add' ? 'Add with online info' : 'Apply'
  const split = search?.split
  const splitFound = split?.ok ? split.value : null

  return (
    <div className="online-review" data-testid="online-review">
      {phase === 'searching' ? (
        <p className="review-status" role="status" data-testid="online-searching">
          <span className="spinner" aria-hidden="true" /> Looking online for &#8220;{title}&#8221;&#8230;
        </p>
      ) : (
        <>
          <section className="review-section" aria-labelledby="review-name">
            <h3 id="review-name" className="review-head">Name online</h3>
            <form className="field" role="search" onSubmit={(event) => { event.preventDefault(); if (name.trim() && !busy) void runSearch(name.trim()) }}>
              <input type="search" aria-labelledby="review-name" dir="auto" autoComplete="off" spellCheck={false} maxLength={120} disabled={busy}
                value={name} onChange={(event) => setName(event.target.value)} data-testid="online-name" />
              <button type="submit" className="reader-control small" disabled={busy || !name.trim()} data-testid="online-search">Search</button>
            </form>
            {unknown && <p className="dialog-note" data-testid="online-nothing">Nothing was found under this name. Try its English or Japanese name.</p>}
          </section>
          <section className="review-section" aria-labelledby="review-covers">
            <h3 id="review-covers" className="review-head">Covers</h3>
            {!search?.hasKey ? (
              <p className="dialog-note" data-testid="covers-need-key">
                They come from AniList{knowsVolumes ? ' and your sites' : ''}. A free ComicVine key brings more:{' '}
                <button type="button" className="link-button" onClick={() => window.mangaShelf.openComicVineSignup()}>get one</button>
                {' '}and add it in Settings.
              </p>
            ) : search.candidates && !search.candidates.ok ? (
              <p className="review-warning" role="status" data-testid="covers-error">{search.candidates.message}</p>
            ) : (
              <>
                <div className="candidate-list" role="radiogroup" aria-label="Which series is it?">
                  {candidates.map((candidate) => (
                    <label key={candidate.id} className={`candidate${selected === candidate.id ? ' is-selected' : ''}`} data-testid="candidate">
                      <input type="radio" name="online-candidate" checked={selected === candidate.id} disabled={busy}
                        onChange={() => choose(candidate.id)} />
                      {candidate.thumbnail
                        ? <img className="candidate-thumb" src={candidate.thumbnail} alt="" />
                        : <span className="candidate-thumb is-empty" aria-hidden="true" />}
                      <span className="candidate-text">
                        <span className="candidate-name">{candidate.name}</span>
                        <span className="micro">
                          {[candidate.startYear, candidate.publisher, plural(candidate.issueCount, 'volume')].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="micro" data-testid="volumes-found" aria-live="polite">
                  {selectedVolumes === 'loading' ? 'Checking volumes…'
                    : selectedVolumes && !selectedVolumes.ok ? selectedVolumes.message
                    : selectedVolumes ? `${plural(selectedVolumes.value.length, 'volume cover')} found${coverVolumes.length < selectedVolumes.value.length ? ` · ${coverVolumes.length} match your volumes` : ''}`
                    : ''}
                </p>
                <label className="check">
                  <input type="checkbox" data-testid="use-covers" checked={useCovers} disabled={busy || !coverVolumes.length}
                    onChange={(e) => setUseCovers(e.target.checked)} />
                  Use these covers
                </label>
              </>
            )}
          </section>

          <section className="review-section" aria-labelledby="review-split">
            <h3 id="review-split" className="review-head">Chapters per volume</h3>
            {splitSource === 'site' && siteSplit ? (
              <p className="micro" data-testid="split-source">
                From <bdi>{shortName(siteSplit.site)}</bdi>: &#8220;{siteSplit.title}&#8221; · {plural(siteSplit.volumeMap.length, 'volume')}, {plural(siteSplit.chapters, 'chapter')}.
              </p>
            ) : split && !split.ok ? (
              <p className="review-warning" role="status" data-testid="split-error">{split.message}</p>
            ) : splitFound ? (
              <p className="micro" data-testid="split-source">
                From Wikipedia: &#8220;{splitFound.source}&#8221; · {plural(splitFound.volumeMap.length, 'volume')}, {plural(sum(splitFound.volumeMap), 'chapter')}.
                {' '}Your folder has {plural(wholeChapters, 'chapter')}.
              </p>
            ) : lookingUpSplit && knowsVolumes ? (
              <p className="dialog-note" role="status" data-testid="split-missing">Asking your sites for a volume list&#8230;</p>
            ) : (
              <p className="dialog-note" data-testid="split-missing">No chapter list was found. You can type one below.</p>
            )}
            {splitNote && <p className="micro">{splitNote}</p>}
            <textarea rows={2} value={splitText} data-testid="split-text" disabled={busy} aria-label="Chapters per volume"
              placeholder="For example 10, 12, 12" onChange={(e) => {
                splitTouched.current = true
                setSplitSource(e.target.value.trim() ? 'manual' : null)
                setSplitText(e.target.value)
                if (e.target.value.trim()) setUseSplit(true)
              }} />
            {useSplit && parsedSplit.error && <span className="micro review-invalid">{parsedSplit.error}</span>}
            <label className="check">
              <input type="checkbox" data-testid="use-split" checked={useSplit} disabled={busy || !splitText.trim()}
                onChange={(e) => { splitTouched.current = true; setUseSplit(e.target.checked) }} />
              Use this volume split{splitReady ? ` (${plural(volumeCount, 'volume')})` : ''}
            </label>
          </section>
        </>
      )}

      {progress && (
        <div className="review-progress" role="status" data-testid="download-progress">
          <span>Downloading covers {progress.done}/{progress.total}</span>
          <progress max={Math.max(1, progress.total)} value={progress.done} />
        </div>
      )}
      {message && <p className="micro" role="status" data-testid="review-message">{message}</p>}
      {error && <p className="dialog-error" role="alert" data-testid="review-error">{error}</p>}

      <div className="settings-actions review-actions">
        <div className="review-actions-left">
          {onBack && phase !== 'downloading' && <button type="button" className="reader-control" onClick={onBack}>Back</button>}
          {phase === 'review' && search && (!search.split.ok || (search.candidates && !search.candidates.ok)) && (
            <button type="button" className="reader-control" onClick={() => void runSearch()} data-testid="online-retry">Try again</button>
          )}
        </div>
        {phase === 'downloading' ? (
          <button type="button" className="reader-control" onClick={cancel} data-testid="cancel-download">Cancel</button>
        ) : (
          <div className="review-actions-right">
            <button type="button" className={nothingFound ? 'button' : 'reader-control'} onClick={() => onSkip(nothingFound, foundAs)} data-testid="online-skip">{skipLabel}</button>
            {!nothingFound && phase === 'review' && (
              <button type="button" className="button" onClick={() => void apply()} data-testid="online-apply">{applyLabel}</button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
