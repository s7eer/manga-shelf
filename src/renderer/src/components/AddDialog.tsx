import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { apart, shortPath } from '../../../shared/apart'
import { isAllThere, placesOf, sameTitle } from '../../../shared/chapter-list'
import type { LostFiles } from '../../../shared/found-again'
import { knownVolumeMap } from '../../../shared/known-series'
import { isNovel } from '../../../shared/kinds'
import { isLoose } from '../../../shared/loose-files'
import { presentError } from '../../../shared/errors'
import type { ScanResult, Series } from '../../../shared/types'
import { isBackupName } from '../../../shared/backup'
import { bringBackBackup } from '../state/backup'
import { findOnDisk, joinFiles, lostFilesOf, takeAgain, tellMoved, type Again, type Doing, type Joined } from '../state/found-again'
import { hasBackend, useLibrary, type AddSeriesOptions } from '../state/library'
import { moveOthers } from '../library/move-others'
import { looksUp } from '../state/looks-up'
import { requestOpenSeries } from '../state/open-series'
import { noteAnswered, noteWaiting } from '../state/waiting-lookups'
import { customCoverUrl } from '../pdf/thumbnails'
import { MOST_LETTERS, plural } from './common'
import { DropToAdd } from './DropToAdd'
import { DialogHead, Modal } from './Modal'
import { showNotice } from './Notices'
import { OnlineReview, type OnlineApply } from './OnlineReview'
import { takeTranslations } from '../translation-files/wishes'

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

/** "4 files left out: a.mobi, b.azw3, c.lit and 1 more." Null when everything is in. */
function describeSkipped(scans: ScanResult[]): string | null {
  const names = scans.flatMap((scan) => scan.skipped ?? []).map((name) => name.split(/[\\/]/).pop()!)
  const more = names.length > 3 ? ` and ${names.length - 3} more` : ''
  const pictures = scans.reduce((sum, scan) => sum + (scan.picturesLeft ?? 0), 0)
  const beyond = scans.reduce((sum, scan) => sum + (scan.beyond ?? 0), 0)
  return [
    names.length ? `${plural(names.length, 'file')} left out: ${names.slice(0, 3).join(', ')}${more}.` : '',
    pictures ? `${plural(pictures, 'picture')} left out.` : '',
    beyond ? `${plural(beyond, 'more folder')} not looked at. Choose a smaller folder to see the rest.` : ''
  ].filter(Boolean).join(' ') || null
}

const NOTHING = 'Nothing to read was found there. Comics: image folders, CBZ, CBR, CB7, CBT, ZIP, RAR, 7Z, TAR or PDF. Novels: EPUB or TXT.'

/** The folder of the whole work, when the chosen one is only a part of it ("One Punch Man\\Volume 3"): somebody new takes a chapter for the work. */
function folderAbove({ rootPath, folderName, loose }: ScanResult): string | null {
  const at = rootPath.endsWith(`\\${folderName}`) ? -1 : rootPath.lastIndexOf(`\\${folderName}\\`)
  return loose || at < 0 ? null : rootPath.slice(0, at + 1 + folderName.length)
}

/** Adds what a person chooses, or drops on the window: a series, single files, books, or a folder with many series. */
export function AddDialog({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const { library, addSeries, importSeries, refreshAniList, ...actions } = useLibrary()
  const [scans, setScans] = useState<ScanResult[]>([])
  /** Which of them are works of the library whose files were moved. */
  const [again, setAgain] = useState<ReadonlyMap<ScanResult, Again>>(new Map())
  /** What the files of a work of this name are up to, once the disk was asked. */
  const [lost, setLost] = useState<{ id: string; files: LostFiles | undefined } | null>(null)
  /** What of the chosen files is not taken, in words. */
  const [skipped, setSkipped] = useState<string | null>(null)
  /** Which of several works to add, by their place in the list. */
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())
  const [title, setTitle] = useState('')
  const [asNew, setAsNew] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [findOnline, setFindOnline] = useState(true)
  /** New works are looked up without being asked for. */
  const looks = useRef(true)
  const [reviewing, setReviewing] = useState(false)
  const [coverPrefix, setCoverPrefix] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const dropped = useRef<string[] | null>(null)
  /** Only the last look counts: a slow one can end after the dialog was closed, or other files were chosen. */
  const turn = useRef(0)
  const works = useRef(library.series)
  works.current = library.series

  const look = useCallback(async (paths: string[]) => {
    if (!paths.length) return
    const mine = ++turn.current
    setError('')
    setReviewing(false)
    setBusy(true)
    try {
      const found = await window.mangaShelf.scanChosen(paths)
      if (mine !== turn.current) return
      const full = found.filter((scan) => scan.chapters.length > 0)
      const isHere = hereIn(works.current)
      const fresh = full.filter((scan) => !isHere(scan))
      const moved = await findOnDisk(fresh, works.current, true)
      if (mine !== turn.current) return
      setAgain(moved)
      setLost(null)
      setScans(fresh)
      // When there is nothing to read at all, the reason below names them.
      setSkipped(full.length ? describeSkipped(found) : null)
      setLeft(new Set())
      setAsNew(false)
      if (fresh.length) {
        setTitle(fresh[0].folderName)
      } else if (full.length) setError(full[0].loose ? 'These files are already in your library.' : 'That folder is already in your library.')
      else setError(reasonFor(found))
    } catch (e) {
      if (mine !== turn.current) return
      setScans([])
      setSkipped(null)
      setError(presentError(e).message)
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }, [])

  // Before anything of it is on the screen: what was chosen the last time would show for a moment.
  useLayoutEffect(() => {
    if (!open) return
    turn.current++
    setScans([]); setSkipped(null); setTitle(''); setError(''); setBusy(false); setReviewing(false)
    setFindOnline(navigator.onLine)
    if (hasBackend()) void looksUp().then((on) => { looks.current = on; if (!on) setFindOnline(false) })
    setCoverPrefix(`new-${crypto.randomUUID().slice(0, 8)}`)
    const paths = dropped.current
    dropped.current = null
    if (paths) void look(paths)
  }, [open, look])

  // The buttons are off while files are looked at, which takes the focus from them. What was found gets it, or the buttons again.
  useEffect(() => {
    const dialog = document.querySelector('#add-dialog')
    if (busy || !dialog || dialog.contains(document.activeElement)) return
    if (scans.length === 1) titleRef.current?.select()
    dialog.querySelector<HTMLElement>(scans.length === 1 ? 'input[name=title]' : scans.length ? '.add-works input' : '.add-choices button')?.focus()
  }, [busy, scans])

  const onDrop = useCallback((paths: string[]) => {
    const backup = paths.find(isBackupName)
    if (backup) { if (open) onClose(); bringBackBackup(backup); return }
    if (open) { void look(paths); return }
    dropped.current = paths
    onOpen()
  }, [open, onOpen, onClose, look])

  const choose = async (pick: () => Promise<string[]>) => {
    if (!hasBackend()) { setError('Files can only be chosen in the desktop app.'); return }
    setError('')
    try {
      const chosen = await pick()
      const paths = takeTranslations(chosen)
      if (paths.length < chosen.length && !paths.length) onClose()
      await look(paths)
    } catch (e) {
      setError(presentError(e).message)
    }
  }
  const chooseFolder = () => choose(async () => { const path = await window.mangaShelf.pickFolder(); return path ? [path] : [] })
  const chooseFiles = () => choose(() => window.mangaShelf.pickFiles())

  const scan = scans.length === 1 ? scans[0] : null
  const several = scans.length > 1
  const above = scan && folderAbove(scan)
  const wanted = scans.filter((_, index) => !left.has(index))
  const novel = !!scan && isBook(scan)
  const found = scan ? again.get(scan) : undefined
  /** A series of this name that the files can join, or one that is these files under another name. */
  const twin = scan && title.trim() ? works.current.find((series) => !series.web && isNovel(series) === novel && [series.title, ...(series.aliases ?? [])].some((name) => sameTitle(name, title))) ?? found?.series : undefined
  const joining = !!twin && !asNew
  const lostNow = twin && found?.series.id === twin.id ? found.lost : lost && lost.id === twin?.id ? lost.files : undefined
  /** The files of that series are gone, and these are in their place: it is read from here, and nothing is added to it. */
  const moved = !!twin && (found?.series.id === twin.id ? found.whole : !!lostNow?.all && !lostNow.unplugged)
  const movedHere = scans.filter((entry) => again.get(entry)?.whole)

  // Somebody has typed the name of another work: nobody has looked for the files of that one yet.
  useEffect(() => {
    if (!twin || found?.series.id === twin.id || lost?.id === twin.id) return
    let open = true
    void lostFilesOf([twin], true).then((files) => { if (open) setLost({ id: twin.id, files: files.get(twin.id) }) })
    return () => { open = false }
  }, [twin, found, lost])
  const defaultMap = (name: string) => scan?.suggestedVolumeMap ?? knownVolumeMap(name)

  /** `found`: what it is called online, when that is not its title. `refused`: what was found there is not wanted. */
  const add = (online?: OnlineApply, found = online?.name, refused = false) => {
    if (!scan) return
    const name = title.trim() || scan.folderName
    const map = online?.volumeMap ?? defaultMap(name)
    const options: AddSeriesOptions = { ...(map ? { volumeMapSource: online?.volumeMap ? online.volumeMapSource ?? 'manual' : 'known' } : {}), ...(found ? { aliases: [found] } : {}) }
    const series = addSeries(scan, name, map, scan.covers ?? online?.covers, options)
    onClose()
    // Under another tab, or far down a large library, it would not be seen.
    showNotice(`${apart(series.title)} is in your library.`, [{ label: 'Undo', run: () => actions.removeSeries(series.id) }, { label: 'Open', run: () => requestOpenSeries(series.id) }])
    if (novel || refused || !(looks.current || online)) return
    // AniList metadata is independent of the ComicVine review: fill it in quietly, and later when nobody answers now.
    noteWaiting(series.id, navigator.onLine ? 'info' : 'all')
    void refreshAniList(series.id).then(({ unanswered }) => { if (!unanswered) noteAnswered(series.id) })
  }

  const join = (series: Series) => {
    if (!scan) return
    onClose()
    if (moved && lostNow) {
      tellMoved([takeAgain(actions, scan, { series, whole: true, lost: lostNow })])
      const others = works.current.filter((work) => work.id !== series.id)
      void moveOthers(actions, others, series.rootPath, scan.rootPath).then((more) => tellMoved(more, true))
      return
    }
    const joined = joinFiles(actions, series.id, scan, lostNow)
    if (!joined) return
    const { replaced } = joined
    const what = whatCame(joined)
    const words = [
      what ? `${what} added to ${series.title}` : replaced ? '' : `${series.title} has all of these already`,
      replaced ? `${plural(replaced, 'chapter')} of ${series.title} ${replaced === 1 ? 'is' : 'are'} read from here now` : ''
    ].filter(Boolean).join('. ')
    const open = { label: 'Open', run: () => requestOpenSeries(series.id) }
    showNotice(words, what || replaced ? [{ label: 'Undo', run: joined.undo }, open] : [open])
  }

  /** The work of the library that was made of files in the same folder, when more of its chapters came into it. */
  const grown = (entry: ScanResult): Series | undefined => (again.has(entry) ? undefined : works.current.find(({ downloadSource: from }) =>
    entry.loose && from?.layout === 'flat' && from.folder.toLowerCase() === entry.rootPath.toLowerCase() && from.name.toLowerCase() === entry.folderName.toLowerCase()))

  /** Several works at once: those of the library are read from here or take what is new, the others are added. */
  const takeAll = async (): Promise<void> => {
    tellMoved(wanted.flatMap((entry) => { const known = again.get(entry); return known ? [takeAgain(actions, entry, known)] : [] }))
    await joinAll(actions, wanted.flatMap((entry) => { const series = grown(entry); return series ? [{ series, scan: entry }] : [] }))
    // One after the other: each is looked up online, and the sites are asked slowly.
    for (const work of wanted) if (!again.has(work) && !grown(work)) await importSeries(work)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (several) {
      onClose()
      void takeAll()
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
            folderName={scan.folderName} onApply={(online) => add(online)} onSkip={(nothing, name) => add(undefined, nothing ? name : undefined, !nothing)} onBack={() => setReviewing(false)} />
        </Modal>
      </>
    )
  }

  const cover = scan?.covers?.['1']
  return (
    <>
      {drop}
      <Modal open={open} onClose={onClose} labelledBy="add-title" id="add-dialog">
        <form onSubmit={submit}>
          <DialogHead id="add-title" title="Add to your library" onClose={onClose} />
          <p className="dialog-note">Comics: image folders, CBZ, CBR, CB7, CBT, ZIP, RAR, 7Z, TAR or PDF. Novels: EPUB or TXT.</p>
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
              {above && (
                <p className="dialog-note add-above" data-testid="add-above">
                  This is only a part. <button type="button" className="link-button" onClick={() => void look([above])}>Take all of <bdi>{scan.folderName}</bdi></button>
                </p>
              )}
              <label className="add-label">
                {novel ? 'Title' : 'Series title'}
                <input ref={titleRef} name="title" type="text" maxLength={MOST_LETTERS} required autoComplete="off" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              {twin && (
                <div className="add-twin" data-testid="add-twin">
                  <p className="micro">
                    You have <bdi>{twin.title}</bdi> already{moved
                      ? <>. Its files are gone from <span title={twin.rootPath}>{shortPath(twin.rootPath)}</span>.</>
                      : <>, with {plural(twin.chapters.length, 'chapter')}.{lostNow?.unplugged ? ' Its drive is not connected.' : ''}</>}
                  </p>
                  <div className="switcher" role="group" aria-label="Where to add these chapters">
                    <button type="button" aria-pressed={!asNew} onClick={() => setAsNew(false)}>{moved ? 'It moved here' : 'Add to it'}</button>
                    <button type="button" aria-pressed={asNew} onClick={() => setAsNew(true)}>Add as a separate series</button>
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
              <legend className="micro" role="status" data-testid="works-found">{scans.length} series found</legend>
              {movedHere.length > 0 && (
                <p className="dialog-note" data-testid="works-moved">
                  {movedHere.length} {movedHere.length === 1 ? 'is in your library. Its' : 'are in your library. Their'} files were moved here.
                </p>
              )}
              {scans.map((work, index) => (
                <label key={`${work.rootPath}|${work.folderName}`} className="check">
                  <input type="checkbox" checked={!left.has(index)} onChange={() => setLeft((old) => { const next = new Set(old); if (!next.delete(index)) next.add(index); return next })} />
                  <bdi>{work.folderName}</bdi>
                  <span className="micro">{again.has(work) || grown(work) ? 'In your library, ' : isBook(work) ? 'Novel, ' : ''}{plural(work.chapters.length, 'chapter')}</span>
                </label>
              ))}
            </fieldset>
          )}
          {!busy && skipped && <p className="dialog-note add-skipped" data-testid="scan-skipped">{skipped}</p>}
          {error && <p className="dialog-error" role="alert">{error}</p>}
          <div className="add-foot">
            <button type="submit" className="button" disabled={busy || (several ? !wanted.length : !scan)}>
              {several ? describeWanted(wanted, again, wanted.filter(grown).length) : joining ? (moved ? 'Read it from here' : 'Add chapters') : scan && findOnline && !novel ? 'Next' : 'Add to library'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}

/** "Add 3 works", "Add 1 work and new chapters", "Read 11 works from here", or both. `grown`: so many of them are there and have more chapters now. */
function describeWanted(wanted: ScanResult[], again: ReadonlyMap<ScanResult, Again>, grown: number): string {
  const back = wanted.filter((scan) => again.has(scan)).length
  const fresh = wanted.length - back - grown
  const add = [fresh ? `${fresh} series` : '', grown ? 'new chapters' : ''].filter(Boolean).join(' and ')
  if (!back) return `Add ${add || '0 series'}`
  return add ? `Add ${add}, read ${back} from here` : `Read ${back} series from here`
}

/** "2 chapters and 1 extra version" */
const whatCame = ({ added, editions }: Pick<Joined, 'added' | 'editions'>): string =>
  [added ? plural(added, 'chapter') : '', editions ? plural(editions, 'extra version') : ''].filter(Boolean).join(' and ')

/** Puts what is new into several works, and says so in one notice for all of them. */
async function joinAll(actions: Doing, more: { series: Series; scan: ScanResult }[]): Promise<void> {
  const came: { series: Series; joined: Joined }[] = []
  for (const { series, scan } of more) {
    const joined = joinFiles(actions, series.id, scan)
    if (joined && whatCame(joined)) came.push({ series, joined })
    // The next one has to find the library with this one in it, or its Undo would not know what came.
    await new Promise((done) => window.setTimeout(done, 50))
  }
  if (!came.length) return
  const [{ series }] = came
  const all = came.reduce((sum, { joined }) => ({ added: sum.added + joined.added, editions: sum.editions + joined.editions }), { added: 0, editions: 0 })
  const undo = { label: 'Undo', run: () => { for (const { joined } of [...came].reverse()) joined.undo() } }
  if (came.length > 1) showNotice(`${whatCame(all)} added to ${came.length} series`, [undo])
  else showNotice(`${whatCame(all)} added to ${series.title}`, [undo, { label: 'Open', run: () => requestOpenSeries(series.id) }])
}

/** Tells of a scan whether the library has all of it. The files of the library are gathered once, however many works were found. */
function hereIn(works: Series[]): (scan: ScanResult) => boolean {
  const local = works.filter((series) => !series.web)
  const folders = new Set(local.filter((series) => !isLoose(series)).map((series) => series.rootPath.toLowerCase()))
  const places = placesOf(local)
  return (scan) => (!scan.loose && folders.has(scan.rootPath.toLowerCase())) || isAllThere(scan, places)
}

/** Why nothing was found: what a single file says of itself, or the names of all that cannot be opened. */
function reasonFor(found: ScanResult[]): string {
  const skipped = found.flatMap((scan) => scan.skipped ?? [])
  const reason = skipped.length === 1 ? /^[^:]+: (.+)$/.exec(skipped[0].split(/[\\/]/).pop()!)?.[1] : undefined
  if (reason) return reason
  return skipped.length ? `${describeSkipped(found)} ${NOTHING.slice(NOTHING.indexOf('Comics'))}` : NOTHING
}
