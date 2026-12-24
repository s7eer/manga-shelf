import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { EditionFolder, EditionFolderStatus, ScanResult, Series } from '../../../shared/types'
import { normalizeAliases } from '../../../shared/download-folders'
import { knownVolumeMap } from '../../../shared/known-series'
import { defaultEditionName, normalizeEditionFolders } from '../../../shared/editions'
import { presentError } from '../../../shared/errors'
import { numbersTell, parseVolumeMap, seriesVolumes, volumesWithoutCover } from '../../../shared/volumes'
import type { MangaDexSplitFound } from '../../../shared/mangadex'
import {
  anilistFacts,
  anilistAuthorLine,
  anilistStatusLabel,
  mediaFromMetadata,
  type AniListMedia,
  type AniListQuery
} from '../../../shared/anilist'
import { isNovel } from '../../../shared/kinds'
import { hasBackend, useLibrary, volumesOf } from '../state/library'
import { showNotice } from './Notices'
import { plural } from './common'
import { ErrorBoundary } from './ErrorBoundary'
import { OnlineReview, type OnlineApply } from './OnlineReview'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { useWebRefresh } from '../state/web-library'
import { openAniListPicker } from '../state/anilist-picker'

export function Modal({ open, onClose, labelledBy, id, children }: { open: boolean; onClose: () => void; labelledBy: string; id: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    // A nested dialog's close event also reaches parent handlers through React: only react to our own.
    <dialog ref={ref} id={id} className="app-dialog" aria-labelledby={labelledBy} onClose={(event) => { if (event.target === event.currentTarget) onClose() }}>
      {open && <ErrorBoundary>{children}</ErrorBoundary>}
    </dialog>
  )
}

export function DialogHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="dialog-head">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>&#215;</button>
    </div>
  )
}

const describeScan = (scan: ScanResult): string => {
  const variants = scan.chapters.reduce((n, c) => n + c.variants.length, 0)
  const base = `${plural(scan.chapters.length, 'chapter')} found`
  return variants ? `${base} · ${plural(variants, 'extra version')}` : base
}

export function AddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { library, addSeries, refreshAniList } = useLibrary()
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [findOnline, setFindOnline] = useState(true)
  const [reviewing, setReviewing] = useState(false)
  const [coverPrefix, setCoverPrefix] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setScan(null); setTitle(''); setError(''); setBusy(false); setReviewing(false)
    setFindOnline(navigator.onLine)
    setCoverPrefix(`new-${crypto.randomUUID().slice(0, 8)}`)
  }, [open])

  const choose = async () => {
    if (!hasBackend()) { setError('Folders can only be chosen in the desktop app.'); return }
    setError('')
    try {
      const path = await window.mangaShelf.pickFolder()
      if (!path) return
      setBusy(true)
      const result = await window.mangaShelf.scanFolder(path)
      if (library.series.some((s) => s.rootPath.toLowerCase() === result.rootPath.toLowerCase())) {
        setError('That folder is already in your library.')
        setScan(null)
        return
      }
      if (!result.chapters.length) {
        setError('No chapters were found in that folder (PDF, CBZ or ZIP files, or folders of images).')
        setScan(null)
        return
      }
      setScan(result)
      setTitle(result.folderName)
      requestAnimationFrame(() => titleRef.current?.select())
    } catch (e) {
      setError(presentError(e).message)
    } finally {
      setBusy(false)
    }
  }

  const defaultMap = (name: string) => scan?.suggestedVolumeMap ?? knownVolumeMap(name)

  const add = (online?: OnlineApply) => {
    if (!scan) return
    const name = title.trim() || scan.folderName
    const map = online?.volumeMap ?? defaultMap(name)
    const source = online?.volumeMap
      ? online.volumeMapSource ?? 'manual'
      : (map ? 'known' as const : undefined)
    const series = addSeries(scan, name, map, online?.covers, source ? { volumeMapSource: source } : undefined)
    onClose()
    // AniList metadata is independent of the ComicVine review: fill it in quietly.
    void refreshAniList(series.id)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!scan) return
    if (!title.trim()) { titleRef.current?.focus(); return }
    if (findOnline && hasBackend()) setReviewing(true)
    else add()
  }

  if (reviewing && scan) {
    return (
      <Modal open={open} onClose={onClose} labelledBy="add-title" id="add-dialog">
        <DialogHead id="add-title" title="Add manga" onClose={onClose} />
        <OnlineReview mode="add" title={title.trim()} chapters={scan.chapters} currentMap={defaultMap(title.trim())}
          knownMap={knownVolumeMap(title.trim(), scan.folderName)} coverPrefix={coverPrefix}
          folderName={scan.folderName} onApply={add} onSkip={() => add()} onBack={() => setReviewing(false)} />
      </Modal>
    )
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy="add-title" id="add-dialog">
      <form onSubmit={submit}>
        <DialogHead id="add-title" title="Add manga" onClose={onClose} />
        <p className="dialog-note">Pick a folder of chapters (PDF, CBZ or ZIP files, or folders of images). Your files are only read, never changed.</p>
        <div className="add-label">
          <span>Folder</span>
          <div className="folder-row">
            <button type="button" className="reader-control" onClick={choose} disabled={busy} data-testid="choose-folder">
              Choose folder&#8230;
            </button>
            <span className="folder-path" title={scan?.rootPath}>{busy ? 'Scanning…' : scan?.rootPath ?? 'No folder chosen'}</span>
          </div>
          {scan && <span className="micro" data-testid="scan-summary">{describeScan(scan)}</span>}
        </div>
        <label className="add-label">
          Series title
          <input ref={titleRef} name="title" type="text" maxLength={80} required autoComplete="off" value={title}
            disabled={!scan} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {scan && (
          <label className="check settings-row">
            <input type="checkbox" checked={findOnline} onChange={(e) => setFindOnline(e.target.checked)} data-testid="find-online" />
            Find covers &amp; volumes online
          </label>
        )}
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <button type="submit" className="button" disabled={!scan || busy}>{scan && findOnline ? 'Next' : 'Add to library'}</button>
      </form>
    </Modal>
  )
}

/**
 * The online review panel opened from a notice ("Review online info") for a series that
 * was added automatically but could not be matched with confidence.
 */
export function OnlineReviewDialog({ seriesId, open, onClose }: { seriesId: string | null; open: boolean; onClose: () => void }) {
  const { library, applyOnlineInfo } = useLibrary()
  const series = seriesId ? library.series.find((entry) => entry.id === seriesId) : undefined
  const folder = series?.downloadSource?.name ?? series?.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? ''
  const knownMap = series ? knownVolumeMap(series.title, folder) : null
  const close = () => onClose()

  return (
    <Modal open={open && !!series} onClose={close} labelledBy="online-review-title" id="online-review-dialog">
      <DialogHead id="online-review-title" title={series ? `Find online: ${series.title}` : 'Find online'} onClose={close} />
      {series ? (
        <OnlineReview
          mode="series"
          title={lookupTitle(series)}
          chapters={series.chapters}
          currentMap={series.volumeMap}
          knownMap={knownMap}
          coverPrefix={series.id}
          folderName={folder}
          aliases={series.aliases}
          anilistId={series.anilist?.id}
          web={series.web}
          onApply={({ volumeMap, volumeMapSource, covers, failedCovers }) => {
            applyOnlineInfo(series.id, {
              ...(volumeMap ? { volumeMap } : {}),
              ...(volumeMap && volumeMapSource ? { volumeMapSource } : {}),
              covers
            })
            const parts = [
              Object.keys(covers).length ? `${plural(Object.keys(covers).length, 'cover')} set` : '',
              volumeMap ? 'volume split updated' : '',
              failedCovers ? `${plural(failedCovers, 'cover')} could not be downloaded` : ''
            ].filter(Boolean)
            showNotice(parts.length ? `${parts.join(', ')}.` : 'Nothing was changed.')
            close()
          }}
          onSkip={close}
        />
      ) : (
        <p className="dialog-note">This series is no longer in your library.</p>
      )}
    </Modal>
  )
}

export function SeriesSettingsDialog({ series, open, onClose, onRemoved }: { series: Series; open: boolean; onClose: () => void; onRemoved: () => void }) {
  const refreshWeb = useWebRefresh()
  const { updateSeries, rescanSeries, removeSeries, setCustomCover, markSeriesMissing, refreshAniList, addDownloadedChapters, applyOnlineInfo } = useLibrary()
  const [title, setTitle] = useState(series.title)
  const [aliasesText, setAliasesText] = useState('')
  const [mapText, setMapText] = useState('')
  const [offset, setOffset] = useState(series.spreadOffset)
  const [direction, setDirection] = useState(series.readingDirection)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [online, setOnline] = useState(false)
  const [aniListBusy, setAniListBusy] = useState(false)
  const [aniListMessage, setAniListMessage] = useState('')
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverMessage, setCoverMessage] = useState('')
  const [splitBusy, setSplitBusy] = useState(false)
  const [splitMessage, setSplitMessage] = useState('')
  const [splitProposal, setSplitProposal] = useState<{ split: MangaDexSplitFound; oldVolumes: number; newVolumes: number } | null>(null)
  const [editions, setEditions] = useState<EditionFolder[]>(() => series.editions?.map((edition) => ({ ...edition })) ?? [])
  const [editionStatus, setEditionStatus] = useState<Record<string, EditionFolderStatus>>({})
  const [checkingEditions, setCheckingEditions] = useState(false)
  const [addingEdition, setAddingEdition] = useState(false)
  const suggested = knownVolumeMap(
    series.title,
    series.downloadSource?.name ?? series.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? ''
  )

  useEffect(() => {
    if (!open) return
    setTitle(series.title)
    setAliasesText((series.aliases ?? []).join(', '))
    setMapText(series.volumeMap?.join(', ') ?? '')
    setOffset(series.spreadOffset)
    setDirection(series.readingDirection)
    setMessage('')
    setError('')
    setConfirmRemove(false)
    setOnline(false)
    setAniListBusy(false)
    setAniListMessage('')
    setCoverBusy(false)
    setCoverMessage('')
    setSplitBusy(false)
    setSplitMessage('')
    setSplitProposal(null)
    setEditions(series.editions?.map((edition) => ({ ...edition })) ?? [])
    setEditionStatus({})
    setCheckingEditions(false)
    // Reset only when the dialog opens: library updates while it is open (cover imports,
    // automatic rescans) must not wipe what the user typed or the status message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // A disconnected edition folder must be visible without waiting for a rescan.
  useEffect(() => {
    if (!open) return
    const list = series.editions ?? []
    if (!list.length || !hasBackend()) return
    let cancelled = false
    setCheckingEditions(true)
    void window.mangaShelf.checkEditionFolders(list).then((statuses) => {
      if (cancelled) return
      setEditionStatus(Object.fromEntries(statuses.map((status) => [status.path, status])))
    }).catch(() => {
      // The folder may simply be offline; the rescan still handles it.
    }).finally(() => {
      if (!cancelled) setCheckingEditions(false)
    })
    return () => { cancelled = true }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const refreshEditionStatus = async (list: EditionFolder[]): Promise<void> => {
    if (!hasBackend() || !list.length) {
      setEditionStatus({})
      return
    }
    setCheckingEditions(true)
    try {
      const statuses = await window.mangaShelf.checkEditionFolders(list)
      setEditionStatus(Object.fromEntries(statuses.map((status) => [status.path, status])))
    } catch {
      setEditionStatus({})
    } finally {
      setCheckingEditions(false)
    }
  }

  const addEditionFolder = async () => {
    if (!hasBackend() || addingEdition) return
    setError('')
    setMessage('')
    setAddingEdition(true)
    try {
      const picked = await window.mangaShelf.pickFolder('edition')
      if (!picked) return
      if (editions.some((edition) => edition.path.toLowerCase() === picked.toLowerCase())) {
        setError('That folder is already added as an edition.')
        return
      }
      const next = [...editions, { name: defaultEditionName(editions), path: picked }]
      setEditions(next)
      void refreshEditionStatus(next)
    } catch (e) {
      setError(presentError(e).message)
    } finally {
      setAddingEdition(false)
    }
  }

  const removeEdition = (index: number) => {
    const edition = editions[index]
    setEditions(editions.filter((_, i) => i !== index))
    if (!edition) return
    setEditionStatus((old) => {
      const next = { ...old }
      delete next[edition.path]
      return next
    })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    let volumeMap: number[] | null
    try {
      volumeMap = parseVolumeMap(mapText, !!(series.web || series.volumesByNumber))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    if (editions.some((edition) => !edition.name.trim())) {
      setError('Give every edition folder a name.')
      return
    }
    const cleaned = normalizeEditionFolders(editions)
    const previous = series.editions ?? []
    const editionsChanged = JSON.stringify(cleaned) !== JSON.stringify(previous)
    const aliases = normalizeAliases(aliasesText.split(',')).filter((alias) => alias.toLowerCase() !== title.trim().toLowerCase())
    const mapChanged = JSON.stringify(volumeMap) !== JSON.stringify(series.volumeMap)
    updateSeries(series.id, {
      title: title.trim() || series.title,
      volumeMap,
      ...(mapChanged ? { volumeMapSource: 'manual' as const } : {}),
      spreadOffset: offset,
      readingDirection: direction,
      editions: cleaned.length ? cleaned : undefined,
      aliases: aliases.length ? aliases : undefined
    })
    if (editionsChanged && hasBackend()) {
      setError('')
      setMessage('Scanning edition folders…')
      try {
        const scan = await window.mangaShelf.scanFolder(series.rootPath, cleaned)
        rescanSeries(series.id, scan, {
          dropVariantNames: [...previous.map((edition) => edition.name), ...cleaned.map((edition) => edition.name)]
        })
      } catch (e) {
        setMessage('')
        setError(`Saved, but the chapters could not be rescanned: ${presentError(e).message}`)
        return
      }
    }
    onClose()
  }

  const rescan = async () => {
    if (!hasBackend()) return
    setError('')
    if (series.web) {
      setMessage('Asking the site…')
      const added = await refreshWeb(series, true)
      setMessage(added === null ? 'The site could not be reached.' : added ? `${plural(added, 'new chapter')}.` : 'No new chapters.')
      return
    }
    setMessage('Scanning…')
    try {
      if (series.downloadSource) {
        // Flat download series share their root with other series; scan only this source.
        const found = await window.mangaShelf.rescanDownloadSeries(series.downloadSource)
        const added = addDownloadedChapters(series.id, found)
        setMessage(added ? `${plural(added, 'new file')}.` : 'No changes found.')
        return
      }
      const scan = await window.mangaShelf.scanFolder(series.rootPath, series.editions ?? [])
      const { added, removed } = rescanSeries(series.id, scan, {
        dropVariantNames: (series.editions ?? []).map((edition) => edition.name)
      })
      setMessage(added || removed ? `${plural(added, 'new file')}, ${removed} removed.` : 'No changes found.')
      void refreshEditionStatus(series.editions ?? [])
    } catch (e) {
      setMessage('')
      setError(presentError(e).message)
      markSeriesMissing(series.id, true)
    }
  }

  const coversFromFolder = async () => {
    if (!hasBackend()) return
    setError('')
    setMessage('Importing covers…')
    try {
      const folder = await window.mangaShelf.pickCoverFolder()
      if (!folder) { setMessage(''); return }
      const candidates = await window.mangaShelf.scanCoverFolder(folder)
      const volumeCount = volumesOf(series).length
      let count = 0
      let failed = 0
      for (const candidate of candidates) {
        if (candidate.volume > volumeCount) continue
        try {
          setCustomCover(series.id, candidate.volume, await window.mangaShelf.importCover(series.id, candidate.volume, candidate.path))
          count++
        } catch {
          failed++
        }
      }
      const skipped = failed ? ` ${plural(failed, 'image')} skipped.` : ''
      setMessage(count ? `${plural(count, 'cover')} set.${skipped}` : 'No images with a volume number in their name (for example vol01.jpg).')
    } catch (e) {
      setMessage('')
      setError(presentError(e).message)
    }
  }

  const findMissingCovers = async () => {
    if (!hasBackend() || coverBusy) return
    setCoverMessage('')
    const missing = volumesWithoutCover(series).map((volume) => volume.number)
    if (!missing.length) {
      setCoverMessage('No more covers found')
      return
    }
    setCoverBusy(true)
    setCoverMessage('Looking for covers…')
    try {
      const result = await window.mangaShelf.findMissingCovers({
        seriesId: series.id,
        title: lookupTitle(series),
        folderName: series.downloadSource?.name ?? series.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? '',
        ...(series.aliases?.length ? { aliases: series.aliases } : {}),
        ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
        volumes: missing
      })
      if (!result.ok) {
        setCoverMessage(result.error === 'not-found' ? 'No more covers found' : result.message)
        return
      }
      const added = Object.keys(result.value.covers).length
      if (!added) {
        setCoverMessage('No more covers found')
        return
      }
      const undo = applyOnlineInfo(series.id, { covers: result.value.covers })
      setCoverMessage(`Added ${plural(added, 'cover')}`)
      showNotice(`Added ${plural(added, 'cover')} for ${series.title}`, [{ label: 'Undo', run: undo }])
    } catch (e) {
      setCoverMessage(presentError(e).message)
    } finally {
      setCoverBusy(false)
    }
  }

  const applyOnline = ({ volumeMap, volumeMapSource, covers, failedCovers }: OnlineApply) => {
    if (volumeMap) {
      updateSeries(series.id, {
        volumeMap,
        volumesByNumber: undefined,
        ...(volumeMapSource ? { volumeMapSource } : {})
      })
      setMapText(volumeMap.join(', '))
      setSplitProposal(null)
      setSplitMessage('')
    }
    for (const [volume, name] of Object.entries(covers)) setCustomCover(series.id, Number(volume), name)
    const parts = [
      Object.keys(covers).length ? plural(Object.keys(covers).length, 'cover') + ' set' : '',
      volumeMap ? 'volume split updated' : '',
      failedCovers ? `${plural(failedCovers, 'cover')} could not be downloaded` : ''
    ].filter(Boolean)
    setError('')
    setMessage(parts.length ? `${parts.join(', ')}.` : 'Nothing was changed.')
    setOnline(false)
  }

  let currentMap: number[] | null = series.volumeMap
  try { currentMap = parseVolumeMap(mapText, !!(series.web || series.volumesByNumber)) } catch { /* keep the saved map */ }

  const seriesFolder = (): string =>
    series.downloadSource?.name ?? series.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? ''

  const volumesByNumber = numbersTell(series)
  /** Ask MangaDex for a split and show the old and new volume counts before applying. */
  const proposeVolumeSplit = async () => {
    if (!hasBackend() || splitBusy) return
    setError('')
    setSplitProposal(null)
    setSplitMessage('Looking for a volume split on MangaDex…')
    setSplitBusy(true)
    try {
      const result = await window.mangaShelf.findVolumeSplit({
        title: lookupTitle(series),
        folderName: seriesFolder(),
        ...(series.aliases?.length ? { aliases: series.aliases } : {}),
        ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
        chapterNumbers: lookupNumbers(series, volumesByNumber),
        ...(volumesByNumber ? { numbered: true } : {})
      })
      if (!result.ok) {
        setSplitMessage(result.error === 'not-found'
          ? 'No volume split was found on MangaDex for this series. You can type it above.'
          : result.message)
        return
      }
      if (!result.value) {
        setSplitMessage('No trustworthy volume split was found on MangaDex for this series. You can type it above.')
        return
      }
      setSplitMessage('')
      setSplitProposal({
        split: result.value,
        oldVolumes: seriesVolumes(series, currentMap).length,
        newVolumes: seriesVolumes({ ...series, volumesByNumber }, result.value.volumeMap).length
      })
    } catch (e) {
      setSplitMessage(presentError(e).message)
    } finally {
      setSplitBusy(false)
    }
  }

  /** Apply the proposed MangaDex split, then fill the covers of volumes that lack one. */
  const applyProposedSplit = async () => {
    const proposal = splitProposal
    if (!proposal || splitBusy || !hasBackend()) return
    setSplitBusy(true)
    setSplitMessage('Applying the MangaDex split…')
    try {
      const volumeMap = [...proposal.split.volumeMap]
      let covers: Record<string, string> = {}
      const missing = volumesWithoutCover({ ...series, volumeMap, volumesByNumber }).map((volume) => volume.number)
      if (missing.length) {
        const filled = await window.mangaShelf.findMissingCovers({
          seriesId: series.id,
          title: lookupTitle(series),
          folderName: seriesFolder(),
          ...(series.aliases?.length ? { aliases: series.aliases } : {}),
          ...(series.anilist?.id ? { anilistId: series.anilist.id } : {}),
          volumes: missing
        }).catch(() => null)
        if (filled?.ok) covers = filled.value.covers
      }
      const undo = applyOnlineInfo(series.id, { volumeMap, volumeMapSource: 'mangadex', volumesByNumber, covers })
      setMapText(volumeMap.join(', '))
      setSplitProposal(null)
      const coverCount = Object.keys(covers).length
      const parts = [
        `Volume split updated from MangaDex · ${plural(proposal.newVolumes, 'volume')}`,
        coverCount ? `${plural(coverCount, 'cover')} added` : ''
      ].filter(Boolean)
      setSplitMessage(`${parts.join(' · ')}.`)
      showNotice(`${parts.join(' · ')}.`, [{ label: 'Undo', run: undo }])
    } catch (e) {
      setSplitMessage(presentError(e).message)
    } finally {
      setSplitBusy(false)
    }
  }

  const volumeSourceText = series.volumeMapSource === 'mangadex'
    ? `Volumes: from MangaDex · ${plural(volumesOf(series).length, 'volume')}`
    : series.volumeMapSource === 'wikipedia'
      ? 'Volumes: from Wikipedia'
      : series.volumeMapSource === 'known'
        ? 'Volumes: built-in split'
        : series.volumeMapSource === 'manual'
          ? 'Volumes: edited by you'
          : ''

  const refreshAniListInfo = async () => {
    setAniListBusy(true)
    setAniListMessage('Looking up AniList…')
    try {
      const result = await refreshAniList(series.id, { force: true, silent: true })
      setAniListMessage(result.message)
    } catch (e) {
      setAniListMessage(presentError(e).message)
    } finally {
      setAniListBusy(false)
    }
  }

  const setAniListSync = (noSync: boolean) => {
    if (!series.anilist) return
    const next = { ...series.anilist }
    if (noSync) next.noSync = true
    else delete next.noSync
    updateSeries(series.id, { anilist: next })
    if (noSync && hasBackend()) void window.mangaShelf.cancelAniListProgress(series.id)
  }

  /** Volumes, covers by volume, other editions and AniList are made for manga. */
  const novel = isNovel(series)
  const aniList = series.anilist
  const aniListFacts = aniList ? anilistFacts(aniList) : []
  const aniListAuthor = aniList ? anilistAuthorLine(aniList) : null

  return (
    <Modal open={open} onClose={onClose} labelledBy="settings-title" id="settings-dialog">
      <Modal open={online} onClose={() => setOnline(false)} labelledBy="online-title" id="online-dialog">
        <DialogHead id="online-title" title="Find online" onClose={() => setOnline(false)} />
        <OnlineReview mode="series" title={title.trim() || series.title} chapters={series.chapters} currentMap={currentMap}
          knownMap={suggested} coverPrefix={series.id} folderName={seriesFolder()} aliases={series.aliases}
          anilistId={series.anilist?.id} web={series.web} onApply={applyOnline} onSkip={() => setOnline(false)} />
      </Modal>
      <form onSubmit={submit}>
        <DialogHead id="settings-title" title="Series settings" onClose={onClose} />
        <p className="dialog-note folder-path" title={series.rootPath}>{series.rootPath}</p>
        <label className="add-label">
          Series title
          <input type="text" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="add-label">
          Also known as
          <input type="text" maxLength={160} value={aliasesText} data-testid="series-aliases"
            placeholder="Other names, separated by commas" onChange={(e) => setAliasesText(e.target.value)} />
          <span className="micro">Used to match downloads to this series (for example the name a downloader uses).</span>
        </label>
        {series.downloadSource && (
          <p className="micro" data-testid="download-source-note">
            Downloaded from <span className="folder-path" title={series.downloadSource.folder}>{series.downloadSource.folder}</span>
          </p>
        )}
        {!novel && <><label className="add-label">
          Chapters per volume
          <textarea rows={2} value={mapText} placeholder="Empty = 10 chapters per volume" onChange={(e) => setMapText(e.target.value)} />
          <span className="micro">Whole-number chapters only; extras like 31.5 join the volume of 31.</span>
        </label>
        <div className="settings-row">
          {suggested && (
            <button type="button" className="reader-control small" onClick={() => setMapText(suggested.join(', '))}>Use default map</button>
          )}
          {hasBackend() && (
            <button type="button" className="reader-control small" onClick={() => void proposeVolumeSplit()} disabled={splitBusy}
              data-testid="update-volume-split">{splitBusy ? 'Checking MangaDex…' : 'Update volume split'}</button>
          )}
        </div>
        {volumeSourceText && <p className="micro" data-testid="volume-source">{volumeSourceText}</p>}</>}
        {splitProposal && (
          <div className="volume-split-proposal" data-testid="volume-split-proposal">
            <p className="micro">
              Current split: {plural(splitProposal.oldVolumes, 'volume')} · From MangaDex: {plural(splitProposal.newVolumes, 'volume')}
              {' '}(&#8220;{splitProposal.split.mangaTitle}&#8221;).
            </p>
            <div className="settings-row">
              <button type="button" className="button" onClick={() => void applyProposedSplit()} disabled={splitBusy}
                data-testid="use-mangadex-split">Use the split from MangaDex</button>
              <button type="button" className="reader-control" onClick={() => { setSplitProposal(null); setSplitMessage('') }}
                disabled={splitBusy}>Keep current</button>
            </div>
          </div>
        )}
        {splitMessage && <p className="micro" role="status" data-testid="volume-split-message">{splitMessage}</p>}
        {!series.chapters.some((chapter) => chapter.kind === 'text') && <fieldset className="settings-row">
          <legend className="sr-only">Reading options</legend>
          <label className="check"><input type="checkbox" checked={offset} onChange={(e) => setOffset(e.target.checked)} /> Offset spreads by one</label>
          <label className="check"><input type="checkbox" checked={direction === 'ltr'} onChange={(e) => setDirection(e.target.checked ? 'ltr' : 'rtl')} /> Left to right</label>
        </fieldset>}
        {!series.web && !novel && <fieldset className="edition-settings" data-testid="edition-settings">
          <legend>Edition folders</legend>
          <p className="micro">
            Another version of the same chapters (for example a colour edition). Each chapter is matched by
            its number: a <code>ch1</code> folder, or <code>ch1.pdf</code>, <code>ch1.cbz</code> or <code>ch1.zip</code>.
            Files are only read, never changed.
          </p>
          {editions.length === 0 && <p className="micro">No edition folders added.</p>}
          {editions.map((edition, index) => {
            const status = editionStatus[edition.path]
            return (
              <div className="edition-row" key={`${edition.path}-${index}`} data-testid="edition-row">
                <input
                  className="edition-name"
                  aria-label={`Name for edition folder ${index + 1}`}
                  maxLength={60}
                  value={edition.name}
                  onChange={(e) => setEditions(editions.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)))}
                  data-testid="edition-name"
                />
                <span className="folder-path edition-path" title={edition.path}>{edition.path}</span>
                {status && (status.exists
                  ? <span className="micro" data-testid="edition-count">{plural(status.chapterCount, 'chapter')}</span>
                  : <span className="edition-missing" data-testid="edition-missing">Folder not found</span>)}
                {!status && checkingEditions && <span className="micro">Checking…</span>}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${edition.name || 'edition'} folder`}
                  data-testid="remove-edition"
                  onClick={() => removeEdition(index)}
                >
                  &#215;
                </button>
              </div>
            )
          })}
          <div className="settings-row">
            <button
              type="button"
              className="reader-control small"
              onClick={() => void addEditionFolder()}
              disabled={addingEdition || !hasBackend()}
              data-testid="add-edition"
            >
              {addingEdition ? 'Choosing…' : 'Add edition folder…'}
            </button>
            {editions.some((edition) => editionStatus[edition.path] && !editionStatus[edition.path].exists) && (
              <span className="micro">Chapters without a matching file use the main chapter.</span>
            )}
          </div>
        </fieldset>}
        {hasBackend() && !novel && (
          <fieldset className="anilist-settings" data-testid="anilist-settings">
            <legend>AniList</legend>
            {aniList ? (
              <>
                <p className="micro" data-testid="anilist-current">
                  {aniList.title}{aniListFacts.length ? ` · ${aniListFacts.join(' · ')}` : ''}{aniListAuthor ? ` · ${aniListAuthor}` : ''}
                </p>
                <label className="check">
                  <input type="checkbox" checked={aniList.noSync === true} onChange={(event) => setAniListSync(event.target.checked)}
                    data-testid="anilist-no-sync" />
                  Don't sync my progress for this series
                </label>
              </>
            ) : (
              <p className="micro" data-testid="anilist-current">No AniList information yet.</p>
            )}
            <div className="settings-row">
              <button type="button" className="reader-control small" onClick={() => void refreshAniListInfo()} disabled={aniListBusy}
                data-testid="refresh-anilist">
                {aniListBusy ? 'Looking up…' : 'Refresh info'}
              </button>
              <button type="button" className="reader-control small" onClick={() => openAniListPicker(series.id)} disabled={aniListBusy}
                data-testid="choose-anilist">
                Choose AniList entry…
              </button>
            </div>
            {aniListMessage && <span className="micro" aria-live="polite" data-testid="anilist-settings-message">{aniListMessage}</span>}
          </fieldset>
        )}
        <div className="settings-row">
          <button type="button" className="reader-control" onClick={rescan} data-testid="rescan-series">{series.web ? 'Check for new chapters' : 'Rescan folder'}</button>
          {!novel && <>
          <button type="button" className="reader-control" onClick={coversFromFolder} data-testid="covers-from-folder">Covers from folder&#8230;</button>
          <button type="button" className="reader-control" onClick={() => void findMissingCovers()} disabled={coverBusy}
            data-testid="find-missing-covers">{coverBusy ? 'Looking for covers…' : 'Find missing covers…'}</button>
          </>}
          {hasBackend() && !novel && (
            <button type="button" className="reader-control" onClick={() => { setMessage(''); setError(''); setOnline(true) }} data-testid="find-online-series">Find online&#8230;</button>
          )}
          <span className="micro" aria-live="polite">{message}</span>
          {coverMessage && <span className="micro" aria-live="polite" data-testid="mangadex-covers-message">{coverMessage}</span>}
        </div>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        {confirmRemove && (
          <p className="dialog-note">
            This removes the series and its reading history (progress, read marks, bookmarks).
            {series.web ? 'Nothing changes on the site.' : 'Your files are not touched.'} This cannot be undone.
          </p>
        )}
        <div className="settings-actions">
          {confirmRemove ? (
            <>
              <button type="button" className="reader-control danger" onClick={() => { removeSeries(series.id); onClose(); onRemoved() }}>
                Confirm remove
              </button>
              <button type="button" className="reader-control" onClick={() => setConfirmRemove(false)}>Keep series</button>
            </>
          ) : (
            <button type="button" className="reader-control" onClick={() => setConfirmRemove(true)}>Remove from library</button>
          )}
          <button type="submit" className="button">Save</button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * The manual "Choose the right AniList entry" picker. Opened from a low-confidence
 * notice or from Series settings, it applies the chosen entry (confidence 100).
 */
export function AniListPickerDialog({ seriesId, open, onClose }: { seriesId: string | null; open: boolean; onClose: () => void }) {
  const { library, applyAniListInfo } = useLibrary()
  const series = seriesId ? library.series.find((entry) => entry.id === seriesId) : undefined
  const [candidates, setCandidates] = useState<AniListMedia[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const queryFor = (target: Series): AniListQuery => ({
    title: target.title,
    folderName: target.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? '',
    seriesId: target.id,
    chapterNumbers: target.chapters.map((chapter) => chapter.number),
    volumeCount: volumesOf(target).length,
    hasCustomCovers: !!target.customCovers && Object.keys(target.customCovers).length > 0
  })

  const load = async (force: boolean) => {
    if (!series || !hasBackend()) return
    setBusy(true)
    setMessage(force ? 'Searching AniList…' : 'Looking up AniList…')
    try {
      const result = await window.mangaShelf.lookupAniList({ ...queryFor(series), force })
      if (!result.ok) {
        setCandidates([])
        setMessage(result.message)
        return
      }
      const list = result.value.candidates.length
        ? result.value.candidates
        : result.value.match
          ? [mediaFromMetadata(result.value.match)]
          : []
      setCandidates(list)
      setMessage(list.length ? '' : `No AniList manga entry was found for “${series.title}”. Try a shorter English title.`)
    } catch (error) {
      setCandidates([])
      setMessage(presentError(error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!open || !series) {
      setCandidates([])
      setMessage('')
      return
    }
    void load(false)
    // Only when the dialog opens or points at another series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seriesId])

  const choose = async (candidate: AniListMedia) => {
    if (!series || !hasBackend()) return
    setBusy(true)
    setMessage('Saving…')
    try {
      const result = await window.mangaShelf.chooseAniListEntry(queryFor(series), candidate.id)
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      if (!result.value.match) {
        setMessage('That entry could not be read from AniList. Try again.')
        return
      }
      const { cover, ...metadata } = result.value.match
      applyAniListInfo(series.id, metadata, cover)
      showNotice('AniList info updated.')
      onClose()
    } catch (error) {
      setMessage(presentError(error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open && !!series} onClose={onClose} labelledBy="anilist-picker-title" id="anilist-picker-dialog">
      <DialogHead id="anilist-picker-title" title={series ? `Choose AniList entry: ${series.title}` : 'Choose AniList entry'} onClose={onClose} />
      <p className="dialog-note">Pick the entry that is this manga. Its synopsis, genres, authors and cover are used.</p>
      {message && <p className={busy ? 'micro' : 'dialog-error'} role="status" data-testid="anilist-picker-message">{message}</p>}
      <ul className="anilist-candidates" data-testid="anilist-candidates">
        {candidates.map((candidate) => (
          <li key={candidate.id} className="anilist-candidate-row" data-testid="anilist-candidate">
            <button type="button" className="anilist-candidate" disabled={busy} onClick={() => void choose(candidate)}
              data-testid={`anilist-pick-${candidate.id}`}>
              <span className="anilist-candidate-title">{candidate.title}</span>
              <span className="micro">
                {[
                  candidate.startYear,
                  candidate.format === 'ONE_SHOT' ? 'One-shot' : 'Manga',
                  candidate.chapters ? plural(candidate.chapters, 'chapter') : null,
                  anilistStatusLabel(candidate.status),
                  candidate.averageScore !== null ? `${candidate.averageScore}%` : null
                ].filter(Boolean).join(' · ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="settings-row">
        <button type="button" className="reader-control small" onClick={() => void load(true)} disabled={busy} data-testid="anilist-search-again">
          Search again
        </button>
        <button type="button" className="reader-control small" onClick={onClose} disabled={busy}>Cancel</button>
      </div>
    </Modal>
  )
}
