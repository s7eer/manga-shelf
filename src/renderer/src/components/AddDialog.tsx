import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { sameTitle, withMoreChapters } from '../../../shared/chapter-list'
import { knownVolumeMap } from '../../../shared/known-series'
import { isNovel } from '../../../shared/kinds'
import { presentError } from '../../../shared/errors'
import type { ScanResult, Series } from '../../../shared/types'
import { hasBackend, useLibrary, type AddSeriesOptions } from '../state/library'
import { requestOpenSeries } from '../state/open-series'
import { customCoverUrl } from '../pdf/thumbnails'
import { plural } from './common'
import { DropToAdd } from './DropToAdd'
import { DialogHead, Modal } from './Modal'
import { showNotice } from './Notices'
import { OnlineReview, type OnlineApply } from './OnlineReview'

const isBook = (scan: ScanResult): boolean => scan.suggestedKind === 'novel'

const describeScan = (scan: ScanResult): string => {
  const variants = scan.chapters.reduce((n, c) => n + c.variants.length, 0)
  const books = isBook(scan) ? scan.suggestedVolumeMap?.length ?? 1 : 0
  return [
    `${plural(scan.chapters.length, 'chapter')} found`,
    books > 1 ? plural(books, 'volume') : '',
    variants ? plural(variants, 'extra version') : ''
  ].filter(Boolean).join(' · ')
}

/** "3 files cannot be opened: a.mobi, b.azw3 and 1 more." Null when everything can. */
function describeSkipped(scans: ScanResult[]): string | null {
  const names = scans.flatMap((scan) => scan.skipped ?? []).map((name) => name.split(/[\\/]/).pop()!)
  if (!names.length) return null
  const more = names.length > 3 ? ` and ${names.length - 3} more` : ''
  return `${plural(names.length, 'file')} cannot be opened: ${names.slice(0, 3).join(', ')}${more}.`
}

const NOTHING = 'Nothing to read was found there. Comics can be folders of pictures, CBZ, CBR, CB7, CBT, ZIP or PDF; books EPUB or TXT.'

/** Adds what a person chooses, or drops on the window: a series, single files, books, or a folder with many series. */
export function AddDialog({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const { library, addSeries, importSeries, refreshAniList, rescanSeries, updateSeries, setCustomCover } = useLibrary()
  const [scans, setScans] = useState<ScanResult[]>([])
  /** Which of several works to add, by their place in the list. */
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())
  const [title, setTitle] = useState('')
  const [asNew, setAsNew] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [findOnline, setFindOnline] = useState(true)
  const [reviewing, setReviewing] = useState(false)
  const [coverPrefix, setCoverPrefix] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const dropped = useRef<string[] | null>(null)
  const works = useRef(library.series)
  works.current = library.series

  const look = useCallback(async (paths: string[]) => {
    if (!paths.length) return
    setError('')
    setReviewing(false)
    setBusy(true)
    try {
      const found = await window.mangaShelf.scanChosen(paths)
      const full = found.filter((scan) => scan.chapters.length > 0)
      const fresh = full.filter((scan) => !isHere(scan, works.current))
      setScans(fresh)
      setLeft(new Set())
      setAsNew(false)
      if (fresh.length) {
        setTitle(fresh[0].folderName)
        requestAnimationFrame(() => titleRef.current?.select())
      } else if (full.length) setError(full[0].loose ? 'These files are already in your library.' : 'That folder is already in your library.')
      else setError(reasonFor(found))
    } catch (e) {
      setScans([])
      setError(presentError(e).message)
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setScans([]); setTitle(''); setError(''); setBusy(false); setReviewing(false)
    setFindOnline(navigator.onLine)
    setCoverPrefix(`new-${crypto.randomUUID().slice(0, 8)}`)
    const paths = dropped.current
    dropped.current = null
    if (paths) void look(paths)
  }, [open, look])

  const onDrop = useCallback((paths: string[]) => {
    if (open) { void look(paths); return }
    dropped.current = paths
    onOpen()
  }, [open, onOpen, look])

  const choose = async (pick: () => Promise<string[]>) => {
    if (!hasBackend()) { setError('Files can only be chosen in the desktop app.'); return }
    setError('')
    try {
      await look(await pick())
    } catch (e) {
      setError(presentError(e).message)
    }
  }
  const chooseFolder = () => choose(async () => { const path = await window.mangaShelf.pickFolder(); return path ? [path] : [] })
  const chooseFiles = () => choose(() => window.mangaShelf.pickFiles())

  const scan = scans.length === 1 ? scans[0] : null
  const several = scans.length > 1
  const wanted = scans.filter((_, index) => !left.has(index))
  const novel = !!scan && isBook(scan)
  /** A series of this name that the files can join. */
  const twin = scan && title.trim() ? works.current.find((series) => !series.web && isNovel(series) === novel && [series.title, ...(series.aliases ?? [])].some((name) => sameTitle(name, title))) : undefined
  const joining = !!twin && !asNew
  const defaultMap = (name: string) => scan?.suggestedVolumeMap ?? knownVolumeMap(name)

  const add = (online?: OnlineApply) => {
    if (!scan) return
    const name = title.trim() || scan.folderName
    const map = online?.volumeMap ?? defaultMap(name)
    const options: AddSeriesOptions = {
      ...(map ? { volumeMapSource: online?.volumeMap ? online.volumeMapSource ?? 'manual' : 'known' } : {}),
      // Its folder holds other things too: only these files belong to the series.
      ...(scan.loose ? { downloadSource: { folder: scan.rootPath, layout: 'flat', name: scan.folderName } } : {})
    }
    const series = addSeries(scan, name, map, scan.covers ?? online?.covers, options)
    onClose()
    // AniList metadata is independent of the ComicVine review: fill it in quietly.
    if (!novel) void refreshAniList(series.id)
  }

  const join = (series: Series) => {
    if (!scan) return
    const { scan: joined, added, volumeMap } = withMoreChapters(series, scan)
    rescanSeries(series.id, joined)
    if (novel && added) {
      const before = (volumeMap?.length ?? 1) - (scan.suggestedVolumeMap?.length ?? 1)
      updateSeries(series.id, { volumeMap })
      for (const [volume, cover] of Object.entries(scan.covers ?? {})) setCustomCover(series.id, before + Number(volume), cover)
    }
    onClose()
    showNotice(added ? `${plural(added, 'chapter')} added to ${series.title}` : `${series.title} has all of these already`, [{ label: 'Open', run: () => requestOpenSeries(series.id) }])
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (several) {
      onClose()
      // One after the other: each is looked up online, and the sites are asked slowly.
      void (async () => { for (const work of wanted) await importSeries(work) })()
      return
    }
    if (!scan) return
    if (!title.trim()) { titleRef.current?.focus(); return }
    if (joining) join(twin)
    else if (findOnline && !novel && hasBackend()) setReviewing(true)
    else add()
  }

  const drop = <DropToAdd onDrop={onDrop} />
  if (reviewing && scan) {
    return (
      <>
        {drop}
        <Modal open={open} onClose={onClose} labelledBy="add-title" id="add-dialog">
          <DialogHead id="add-title" title="Add to your library" onClose={onClose} />
          <OnlineReview mode="add" title={title.trim()} chapters={scan.chapters} currentMap={defaultMap(title.trim())}
            knownMap={knownVolumeMap(title.trim(), scan.folderName)} coverPrefix={coverPrefix}
            folderName={scan.folderName} onApply={add} onSkip={() => add()} onBack={() => setReviewing(false)} />
        </Modal>
      </>
    )
  }

  const skipped = describeSkipped(scans)
  const cover = scan?.covers?.['1']
  return (
    <>
      {drop}
      <Modal open={open} onClose={onClose} labelledBy="add-title" id="add-dialog">
        <form onSubmit={submit}>
          <DialogHead id="add-title" title="Add to your library" onClose={onClose} />
          <p className="dialog-note">Comics as folders of pictures, CBZ, CBR, CB7, ZIP or PDF. Novels as EPUB or TXT. You can also drop them on this window. Your files are only read, never changed.</p>
          <div className="settings-row add-choices">
            <button type="button" className="reader-control" onClick={() => void chooseFolder()} disabled={busy} data-testid="choose-folder">Choose folder&#8230;</button>
            <button type="button" className="reader-control" onClick={() => void chooseFiles()} disabled={busy} data-testid="choose-files">Choose files&#8230;</button>
          </div>
          {busy && <p className="review-status" role="status"><span className="spinner" aria-hidden="true" />Looking at your files&#8230;</p>}
          {!busy && scan && (
            <>
              <div className="add-found">
                {cover && <span className="row-cover" aria-hidden="true"><img src={customCoverUrl(cover)} alt="" /></span>}
                <span className="row-words">
                  <strong className="micro" role="status" data-testid="scan-summary">{describeScan(scan)}</strong>
                  <span className="folder-path" title={scan.rootPath}>{scan.rootPath}</span>
                </span>
              </div>
              <label className="add-label">
                {novel ? 'Title' : 'Series title'}
                <input ref={titleRef} name="title" type="text" maxLength={80} required autoComplete="off" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              {twin && (
                <div className="add-twin" data-testid="add-twin">
                  <p className="micro">You have <bdi>{twin.title}</bdi> already, with {plural(twin.chapters.length, 'chapter')}.</p>
                  <div className="switcher" role="group" aria-label="Where to add these chapters">
                    <button type="button" aria-pressed={!asNew} onClick={() => setAsNew(false)}>Add to it</button>
                    <button type="button" aria-pressed={asNew} onClick={() => setAsNew(true)}>Keep apart</button>
                  </div>
                </div>
              )}
              {!novel && !joining && (
                <label className="check settings-row">
                  <input type="checkbox" checked={findOnline} onChange={(e) => setFindOnline(e.target.checked)} data-testid="find-online" />
                  Find covers &amp; volumes online
                </label>
              )}
            </>
          )}
          {!busy && several && (
            <fieldset className="add-works">
              <legend className="micro" role="status" data-testid="works-found">{plural(scans.length, 'work')} found</legend>
              {scans.map((work, index) => (
                <label key={`${work.rootPath}|${work.folderName}`} className="check">
                  <input type="checkbox" checked={!left.has(index)} onChange={() => setLeft((old) => { const next = new Set(old); if (!next.delete(index)) next.add(index); return next })} />
                  <bdi>{work.folderName}</bdi>
                  <span className="micro">{isBook(work) ? 'Novel, ' : ''}{plural(work.chapters.length, 'chapter')}</span>
                </label>
              ))}
            </fieldset>
          )}
          {!busy && skipped && <p className="dialog-note" data-testid="scan-skipped">{skipped}</p>}
          {error && <p className="dialog-error" role="alert">{error}</p>}
          <button type="submit" className="button" disabled={busy || (several ? !wanted.length : !scan)}>
            {several ? `Add ${plural(wanted.length, 'work')}` : joining ? 'Add chapters' : scan && findOnline && !novel ? 'Next' : 'Add to library'}
          </button>
        </form>
      </Modal>
    </>
  )
}

/** Is there nothing in this scan that the library does not have? */
function isHere(scan: ScanResult, works: Series[]): boolean {
  if (!scan.loose) return works.some((series) => series.rootPath.toLowerCase() === scan.rootPath.toLowerCase() && series.downloadSource?.layout !== 'flat')
  return works.some((series) => !series.web && withMoreChapters(series, scan).added === 0)
}

/** Why nothing was found: what a single file says of itself, or the names of all that cannot be opened. */
function reasonFor(found: ScanResult[]): string {
  const skipped = found.flatMap((scan) => scan.skipped ?? [])
  const reason = skipped.length === 1 ? /^[^:]+: (.+)$/.exec(skipped[0].split(/[\\/]/).pop()!)?.[1] : undefined
  if (reason) return reason
  return skipped.length ? `${describeSkipped(found)} ${NOTHING.slice(NOTHING.indexOf('Comics'))}` : NOTHING
}
