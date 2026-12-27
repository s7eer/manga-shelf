import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { EditionFolder, EditionFolderStatus, Series } from '../../../shared/types'
import { apart } from '../../../shared/apart'
import { normalizeAliases, typedAliases } from '../../../shared/download-folders'
import { isLoose } from '../../../shared/loose-files'
import { knownVolumeMap } from '../../../shared/known-series'
import { sameTitle } from '../../../shared/chapter-list'
import { defaultEditionName, normalizeEditionFolders } from '../../../shared/editions'
import { presentError } from '../../../shared/errors'
import { numbersTell, parseVolumeMap, seriesVolumes, volumesWithoutCover } from '../../../shared/volumes'
import type { SplitOnSite } from '../../../shared/volume-lists'
import { anilistFacts, anilistAuthorLine } from '../../../shared/anilist'
import { isNovel } from '../../../shared/kinds'
import { savedStay } from '../library/work-facts'
import { hasBackend, useLibrary, volumesOf } from '../state/library'
import { showNotice } from './Notices'
import { MOST_LETTERS, plural } from './common'
import { DialogHead, Modal } from './Modal'
import { OnlineReview, type OnlineApply } from './OnlineReview'
import { lookupNumbers, lookupTitle } from '../../../shared/web-series'
import { lostFilesOf } from '../state/found-again'
import { isDownloadFolder, lookAtWork } from '../state/scan-work'
import { useWebRefresh } from '../state/web-library'
import { openAniListPicker } from '../state/anilist-picker'
import { useMoveWork } from '../library/useMoveWork'
import { shortName } from '../sites/names'
import { useNav } from '../state/nav'
import { useSourceList } from '../state/sources'
import { withCoversHere } from '../pdf/thumbnails'
import { MoreFolders } from './MoreFolders'
import { MoveQuestion } from './MoveQuestion'

export { AddDialog } from './AddDialog'
export { AniListPickerDialog } from './AniListPicker'
export { DialogHead, Modal } from './Modal'

/** The other names of a series with the one it was found under online; undefined when that one is known. */
const withName = ({ title, aliases = [] }: Series, name: string | undefined): string[] | undefined =>
  (name && ![title, ...aliases].some((known) => sameTitle(known, name)) ? normalizeAliases([...aliases, name]) : undefined)

/**
 * The online review panel opened from a notice ("Review online info") for a series that
 * was added automatically but could not be matched with confidence.
 */
export function OnlineReviewDialog({ seriesId, open, onClose }: { seriesId: string | null; open: boolean; onClose: () => void }) {
  const { library, applyOnlineInfo, updateSeries } = useLibrary()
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
          covered={Object.keys(withCoversHere(series).customCovers ?? {}).map(Number)}
          onApply={({ volumeMap, volumeMapSource, covers, failedCovers, name }) => {
            const aliases = withName(series, name)
            if (aliases) updateSeries(series.id, { aliases })
            applyOnlineInfo(series.id, {
              ...(volumeMap ? { volumeMap } : {}),
              ...(volumeMap && volumeMapSource ? { volumeMapSource } : {}),
              covers
            })
            const parts = [
              Object.keys(covers).length ? `${plural(Object.keys(covers).length, 'cover')} set` : '',
              volumeMap ? 'volume split changed' : '',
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
  const move = useMoveWork(series)
  const { navigate } = useNav()
  /** One of one's own sites can be asked for volumes and their covers. */
  const knowsVolumes = useSourceList().sources.some(({ volumes }) => volumes)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [online, setOnline] = useState(false)
  const [aniListBusy, setAniListBusy] = useState(false)
  const [aniListMessage, setAniListMessage] = useState('')
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverMessage, setCoverMessage] = useState('')
  const [splitBusy, setSplitBusy] = useState(false)
  const [splitMessage, setSplitMessage] = useState('')
  const [splitProposal, setSplitProposal] = useState<{ split: SplitOnSite; oldVolumes: number; newVolumes: number } | null>(null)
  const [editions, setEditions] = useState<EditionFolder[]>(() => series.editions?.map((edition) => ({ ...edition })) ?? [])
  const [editionStatus, setEditionStatus] = useState<Record<string, EditionFolderStatus>>({})
  const [checkingEditions, setCheckingEditions] = useState(false)
  const [addingEdition, setAddingEdition] = useState(false)
  const suggested = knownVolumeMap(
    series.title,
    series.downloadSource?.name ?? series.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? ''
  )

  // Before anything of it is on the screen: with empty fields it would say for a moment that something was changed.
  useLayoutEffect(() => {
    if (!open) return
    setTitle(series.title)
    setAliasesText((series.aliases ?? []).join(', '))
    setMapText(series.volumeMap?.join(', ') ?? '')
    setOffset(series.spreadOffset)
    setDirection(series.readingDirection)
    setMessage('')
    setError('')
    move.forget()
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

  // The volumes may be looked up anew while the dialog is open. The field follows until somebody types in it:
  // saved as it was, the old split would come back as one that was typed.
  const savedMap = series.volumeMap?.join(', ') ?? ''
  const shownMap = useRef(savedMap)
  useEffect(() => {
    const before = shownMap.current
    shownMap.current = savedMap
    setMapText((text) => (text === before ? savedMap : text))
  }, [savedMap])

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

  const savedAliases = series.aliases ?? []
  // A work from a download folder has its own title among them.
  const wantedAliases = aliasesText.trim() === savedAliases.join(', ') ? savedAliases
    : typedAliases(aliasesText, savedAliases).filter((alias) => alias.toLowerCase() !== title.trim().toLowerCase())
  /** Something was typed or chosen here that the work does not have yet. */
  const unsaved = (title.trim() !== '' && title.trim() !== series.title) || mapText.trim() !== savedMap || offset !== series.spreadOffset || direction !== series.readingDirection
    || JSON.stringify(wantedAliases) !== JSON.stringify(savedAliases) || JSON.stringify(editions) !== JSON.stringify(series.editions ?? [])

  /** Throws what a person has to put right first. */
  const save = async (): Promise<void> => {
    const volumeMap = parseVolumeMap(mapText, !!(series.web || series.volumesByNumber))
    if (editions.some((edition) => !edition.name.trim())) throw new Error('Give every edition folder a name.')
    const cleaned = normalizeEditionFolders(editions)
    const previous = series.editions ?? []
    const editionsChanged = JSON.stringify(cleaned) !== JSON.stringify(previous)
    const mapChanged = JSON.stringify(volumeMap) !== JSON.stringify(series.volumeMap)
    // Before the new title is shown: how translations write its names is kept under the title.
    if (title.trim() && title.trim() !== series.title && hasBackend()) await window.mangaShelf.carryWorkNames(series.title, title.trim()).catch(() => undefined)
    updateSeries(series.id, {
      title: title.trim() || series.title,
      volumeMap,
      ...(mapChanged ? { volumeMapSource: 'manual' as const } : {}),
      spreadOffset: offset,
      readingDirection: direction,
      editions: cleaned.length ? cleaned : undefined,
      aliases: wantedAliases.length ? wantedAliases : undefined
    })
    if (editionsChanged && hasBackend()) {
      setError('')
      setMessage('Scanning edition folders…')
      try {
        const { scan, lost, stillMissing } = await lookAtWork(series, cleaned)
        rescanSeries(series.id, scan, {
          lost, stillMissing,
          dropVariantNames: [...previous.map((edition) => edition.name), ...cleaned.map((edition) => edition.name)]
        })
      } catch (e) {
        setMessage('')
        throw new Error(`Saved, but the chapters could not be checked again: ${presentError(e).message}`)
      }
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void save().then(onClose, (e) => setError(e instanceof Error ? e.message : String(e)))
  }
  /** Closed by the cross or Escape. Other buttons here act at once, so what was only typed must not go without a word. */
  const close = () => {
    // Closing a dialog is told twice: by the button, and by the dialog itself once it is gone.
    if (open && unsaved) {
      showNotice(`The changes to ${apart(series.title)} were not saved.`, [{
        label: 'Save them', run: () => { void save().catch((e) => showNotice(e instanceof Error ? e.message : String(e))) }
      }])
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
      if (series.downloadSource && !(isLoose(series) && !(await isDownloadFolder(series.downloadSource.folder)))) {
        // Flat download series share their root with other series; scan only this source.
        const found = await window.mangaShelf.rescanDownloadSeries(series.downloadSource)
        const lost = (await lostFilesOf([series])).get(series.id)
        const { added, editions, replaced } = addDownloadedChapters(series.id, found, lost)
        const fresh = added + editions + replaced
        if (!fresh && lost?.all) throw new Error('ENOENT')
        setMessage(fresh ? `${plural(fresh, 'new file')}.` : 'No changes found.')
        return
      }
      const { scan, lost, stillMissing } = await lookAtWork(series)
      const { added, removed, kept } = rescanSeries(series.id, scan, {
        lost, stillMissing,
        dropVariantNames: (series.editions ?? []).map((edition) => edition.name),
        changed: 'all'
      })
      if (kept) setMessage('The folder is empty or no longer there, so its chapters were kept. Put the files back, or press “Change folder…”.')
      else setMessage(added || removed ? `${plural(added, 'new file')}, ${removed} removed.` : 'No changes found.')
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
    const missing = volumesWithoutCover(withCoversHere(series)).map((volume) => volume.number)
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

  const applyOnline = ({ volumeMap, volumeMapSource, covers, failedCovers, name }: OnlineApply) => {
    const aliases = withName(series, name)
    if (aliases) {
      updateSeries(series.id, { aliases })
      setAliasesText(aliases.join(', '))
    }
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
      volumeMap ? 'volume split changed' : '',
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
  /** Ask the sites that know it for a split, and show the old and new volume counts before applying. */
  const proposeVolumeSplit = async () => {
    if (!hasBackend() || splitBusy) return
    setError('')
    setSplitProposal(null)
    setSplitMessage('Looking for a volume split on your sites…')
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
        setSplitMessage(result.message)
        return
      }
      if (!result.value) {
        setSplitMessage('None of your sites has a volume split that fits. You can type it above.')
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

  /** Apply the proposed split, then fill the covers of volumes that lack one. */
  const applyProposedSplit = async () => {
    const proposal = splitProposal
    if (!proposal || splitBusy || !hasBackend()) return
    setSplitBusy(true)
    setSplitMessage('Applying it…')
    try {
      const volumeMap = [...proposal.split.volumeMap]
      let covers: Record<string, string> = {}
      const missing = volumesWithoutCover({ ...withCoversHere(series), volumeMap, volumesByNumber }).map((volume) => volume.number)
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
      const undo = applyOnlineInfo(series.id, { volumeMap, volumeMapSource: 'site', volumesByNumber, covers })
      setMapText(volumeMap.join(', '))
      setSplitProposal(null)
      const coverCount = Object.keys(covers).length
      const parts = [
        `Volume split from ${shortName(proposal.split.site)} · ${plural(proposal.newVolumes, 'volume')}`,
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

  const volumeSourceText = series.volumeMapSource === 'site'
    ? `Volumes: from a site · ${plural(volumesOf(series).length, 'volume')}`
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
    <Modal open={open} onClose={close} labelledBy="settings-title" id="settings-dialog">
      <Modal open={online} onClose={() => setOnline(false)} labelledBy="online-title" id="online-dialog">
        <DialogHead id="online-title" title="Find online" onClose={() => setOnline(false)} />
        <OnlineReview mode="series" title={lookupTitle({ ...series, title: title.trim() || series.title })} chapters={series.chapters} currentMap={currentMap}
          knownMap={suggested} coverPrefix={series.id} folderName={seriesFolder()} aliases={series.aliases}
          anilistId={series.anilist?.id} web={series.web} covered={Object.keys(withCoversHere(series).customCovers ?? {}).map(Number)} onApply={applyOnline} onSkip={() => setOnline(false)} />
      </Modal>
      <form onSubmit={submit}>
        <DialogHead id="settings-title" title="Series settings" onClose={close} />
        <p className="dialog-note folder-path" title={series.rootPath}>{series.rootPath}</p>
        <MoreFolders series={series} />
        <label className="add-label">
          Series title
          <input type="text" maxLength={MOST_LETTERS} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="add-label">
          Also known as
          <input type="text" maxLength={2000} value={aliasesText} data-testid="series-aliases"
            placeholder="Other names, separated by commas" onChange={(e) => setAliasesText(e.target.value)} />
        </label>
        {series.downloadSource && series.downloadSource.folder !== series.rootPath && (
          <p className="micro" data-testid="download-source-note">
            Downloaded from <span className="folder-path" title={series.downloadSource.folder}>{series.downloadSource.folder}</span>
          </p>
        )}
        {!novel && <><label className="add-label">
          Chapters per volume
          <textarea rows={2} value={mapText} placeholder="Empty = 10 chapters per volume" onChange={(e) => setMapText(e.target.value)} />
        </label>
        <div className="settings-row">
          {suggested && (
            <button type="button" className="reader-control small" onClick={() => setMapText(suggested.join(', '))}>Use the default split</button>
          )}
          {knowsVolumes && (
            <button type="button" className="reader-control small" onClick={() => void proposeVolumeSplit()} disabled={splitBusy}
              data-testid="update-volume-split">{splitBusy ? 'Asking your sites…' : 'Look up volumes'}</button>
          )}
        </div>
        {volumeSourceText && <p className="micro" data-testid="volume-source">{volumeSourceText}</p>}</>}
        {splitProposal && (
          <div className="volume-split-proposal" data-testid="volume-split-proposal">
            <p className="micro">
              Current split: {plural(splitProposal.oldVolumes, 'volume')} · From <bdi>{shortName(splitProposal.split.site)}</bdi>: {plural(splitProposal.newVolumes, 'volume')}
              {' '}(&#8220;{splitProposal.split.title}&#8221;).
            </p>
            <div className="settings-row">
              <button type="button" className="button" onClick={() => void applyProposedSplit()} disabled={splitBusy}
                data-testid="use-site-split">Use this split</button>
              <button type="button" className="reader-control" onClick={() => { setSplitProposal(null); setSplitMessage('') }}
                disabled={splitBusy}>Keep current</button>
            </div>
          </div>
        )}
        {splitMessage && <p className="micro" role="status" data-testid="volume-split-message">{splitMessage}</p>}
        {!series.chapters.some((chapter) => chapter.kind === 'text') && <fieldset className="settings-row">
          <legend className="sr-only">Reading options</legend>
          <label className="check"><input type="checkbox" checked={offset} onChange={(e) => setOffset(e.target.checked)} /> Shift pages by one in every chapter</label>
          <label className="check"><input type="checkbox" checked={direction === 'ltr'} onChange={(e) => setDirection(e.target.checked ? 'ltr' : 'rtl')} /> Left to right</label>
        </fieldset>}
        {!series.web && !novel && <fieldset className="edition-settings" data-testid="edition-settings">
          <legend>Edition folders</legend>
          <p className="micro">Another version of the same chapters, for example in colour.</p>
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
          <button type="button" className="reader-control" onClick={rescan} data-testid="rescan-series">{series.web ? 'Check for new chapters' : 'Check folder again'}</button>
          {!series.web && hasBackend() && <button type="button" className="reader-control" onClick={() => { setMessage(''); setError(''); void move.choose() }} disabled={move.busy} data-testid="change-folder">{move.busy ? 'Scanning…' : 'Change folder…'}</button>}
          {series.web && <button type="button" className="reader-control" data-testid="change-site" onClick={() => { close(); navigate({ name: 'source-manga', sourceId: series.web!.sourceId, url: series.web!.url, others: true }) }}>Change site…</button>}
          {!novel && <>
          <button type="button" className="reader-control" onClick={coversFromFolder} data-testid="covers-from-folder">Covers from folder&#8230;</button>
          {knowsVolumes && <button type="button" className="reader-control" onClick={() => void findMissingCovers()} disabled={coverBusy}
            data-testid="find-missing-covers">{coverBusy ? 'Looking for covers…' : 'Find missing covers…'}</button>}
          </>}
          {hasBackend() && !novel && (
            <button type="button" className="reader-control" onClick={() => { setMessage(''); setError(''); setOnline(true) }} data-testid="find-online-series">Find online&#8230;</button>
          )}
          <span className="micro" aria-live="polite">{message || move.said}</span>
          {coverMessage && <span className="micro" aria-live="polite" data-testid="missing-covers-message">{coverMessage}</span>}
        </div>
        <MoveQuestion series={series} move={move} />
        {/* Always in sight, with what it has to say: the dialog is higher than most windows. */}
        <div className="settings-foot">
          {(error || move.error) && <p className="dialog-error" role="alert">{error || move.error}</p>}
          {confirmRemove && (
            <p className="dialog-note">
              This removes the series and its reading history (progress, read chapters, bookmarks).{' '}
              {series.web ? `Nothing changes on the site.${savedStay(series)}` : 'Your files are not changed.'} This cannot be undone.
            </p>
          )}
          <div className="settings-actions">
            {confirmRemove ? (
              <>
                <button type="button" className="reader-control danger" onClick={() => { removeSeries(series.id); onClose(); onRemoved() }}>
                  Remove series
                </button>
                <button type="button" className="reader-control" onClick={() => setConfirmRemove(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" className="reader-control" onClick={() => setConfirmRemove(true)}>Remove from library</button>
            )}
            <button type="submit" className="button">{unsaved ? 'Save' : 'Done'}</button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
