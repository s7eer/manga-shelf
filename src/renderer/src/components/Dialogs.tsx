import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { ScanResult, Series } from '../../../shared/types'
import { knownVolumeMap } from '../../../shared/known-series'
import { parseVolumeMap } from '../../../shared/volumes'
import { hasBackend, useLibrary, volumesOf } from '../state/library'
import { plural } from './common'

function Modal({ open, onClose, labelledBy, id, children }: { open: boolean; onClose: () => void; labelledBy: string; id: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    <dialog ref={ref} id={id} className="app-dialog" aria-labelledby={labelledBy} onClose={onClose}>
      {open && children}
    </dialog>
  )
}

function DialogHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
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
  const { library, addSeries } = useLibrary()
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) { setScan(null); setTitle(''); setError(''); setBusy(false) }
  }, [open])

  const choose = async () => {
    if (!hasBackend()) { setError('Folders can only be chosen in the desktop app.'); return }
    setError('')
    const path = await window.mangaShelf.pickFolder()
    if (!path) return
    setBusy(true)
    try {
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
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!scan) return
    const name = title.trim()
    if (!name) { titleRef.current?.focus(); return }
    addSeries(scan, name, scan.suggestedVolumeMap ?? knownVolumeMap(name))
    onClose()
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
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <button type="submit" className="button" disabled={!scan || busy}>Add to library</button>
      </form>
    </Modal>
  )
}

export function AppSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [gpuAcceleration, setGpuAcceleration] = useState(false)
  const [autoImportFolder, setAutoImportFolder] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [restartRequired, setRestartRequired] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    if (!hasBackend()) {
      setError('Settings are available in the desktop app.')
      return
    }
    let cancelled = false
    setError('')
    setLoading(true)
    void window.mangaShelf.getSettings().then((settings) => {
      if (cancelled) return
      setGpuAcceleration(settings.gpuAcceleration)
      setAutoImportFolder(settings.autoImportFolder ?? null)
    }).catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [open])

  const changeGpu = async (on: boolean) => {
    if (!hasBackend()) return
    const previous = gpuAcceleration
    setGpuAcceleration(on)
    setSaving(true)
    setError('')
    try {
      const saved = await window.mangaShelf.setGpuAcceleration(on)
      setGpuAcceleration(saved.gpuAcceleration)
      setRestartRequired(true)
    } catch (cause) {
      setGpuAcceleration(previous)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const changeAutoImport = async (pick: boolean) => {
    if (!hasBackend()) return
    setError('')
    try {
      const saved = pick ? await window.mangaShelf.pickAutoImportFolder() : await window.mangaShelf.setAutoImportFolder(null)
      if (saved) setAutoImportFolder(saved.autoImportFolder ?? null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+':s*(?:Error:s*)?/, '') : String(cause))
    }
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy="app-settings-title" id="app-settings-dialog">
      <DialogHead id="app-settings-title" title="Settings" onClose={onClose} />
      <label className="check settings-row">
        <input type="checkbox" checked={gpuAcceleration} disabled={loading || saving || !hasBackend()}
          onChange={(event) => void changeGpu(event.target.checked)} />
        Smooth animations (uses more memory)
      </label>
      <div className="add-label" data-testid="auto-import">
        <span>Auto-import folder</span>
        <div className="folder-row">
          <button type="button" className="reader-control" disabled={loading || !hasBackend()} onClick={() => void changeAutoImport(true)}
            data-testid="choose-auto-import">Choose&#8230;</button>
          {autoImportFolder && (
            <button type="button" className="reader-control" onClick={() => void changeAutoImport(false)}>Turn off</button>
          )}
          <span className="folder-path" title={autoImportFolder ?? undefined} data-testid="auto-import-path">{autoImportFolder ?? 'Off'}</span>
        </div>
        <span className="micro">New series folders that appear here are added to your library. Nothing in the folder is changed.</span>
      </div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {restartRequired && (
        <div className="settings-actions">
          <span className="micro">Restart to apply this change.</span>
          <button type="button" className="button" onClick={() => window.mangaShelf.relaunch()}>Restart now</button>
        </div>
      )}
    </Modal>
  )
}

export function SeriesSettingsDialog({ series, open, onClose, onRemoved }: { series: Series; open: boolean; onClose: () => void; onRemoved: () => void }) {
  const { updateSeries, rescanSeries, removeSeries, setCustomCover } = useLibrary()
  const [title, setTitle] = useState(series.title)
  const [mapText, setMapText] = useState('')
  const [offset, setOffset] = useState(series.spreadOffset)
  const [direction, setDirection] = useState(series.readingDirection)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const suggested = knownVolumeMap(series.title, series.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? '')

  useEffect(() => {
    if (!open) return
    setTitle(series.title)
    setMapText(series.volumeMap?.join(', ') ?? '')
    setOffset(series.spreadOffset)
    setDirection(series.readingDirection)
    setMessage('')
    setError('')
    setConfirmRemove(false)
    // Reset only when the dialog opens: library updates while it is open (cover imports,
    // automatic rescans) must not wipe what the user typed or the status message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    let volumeMap: number[] | null
    try {
      volumeMap = parseVolumeMap(mapText)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    updateSeries(series.id, { title: title.trim() || series.title, volumeMap, spreadOffset: offset, readingDirection: direction })
    onClose()
  }

  const rescan = async () => {
    if (!hasBackend()) return
    setError('')
    setMessage('Scanning…')
    try {
      const scan = await window.mangaShelf.scanFolder(series.rootPath)
      const { added, removed } = rescanSeries(series.id, scan)
      setMessage(added || removed ? `${plural(added, 'new file')}, ${removed} removed.` : 'No changes found.')
    } catch (e) {
      setMessage('')
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const coversFromFolder = async () => {
    if (!hasBackend()) return
    setError('')
    const folder = await window.mangaShelf.pickCoverFolder()
    if (!folder) return
    setMessage('Importing covers…')
    try {
      const candidates = await window.mangaShelf.scanCoverFolder(folder)
      const volumeCount = volumesOf(series).length
      let count = 0
      for (const candidate of candidates) {
        if (candidate.volume > volumeCount) continue
        setCustomCover(series.id, candidate.volume, await window.mangaShelf.importCover(series.id, candidate.volume, candidate.path))
        count++
      }
      setMessage(count ? `${plural(count, 'cover')} set.` : 'No images with a volume number in their name (for example vol01.jpg).')
    } catch (e) {
      setMessage('')
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy="settings-title" id="settings-dialog">
      <form onSubmit={submit}>
        <DialogHead id="settings-title" title="Series settings" onClose={onClose} />
        <p className="dialog-note folder-path" title={series.rootPath}>{series.rootPath}</p>
        <label className="add-label">
          Series title
          <input type="text" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="add-label">
          Chapters per volume
          <textarea rows={2} value={mapText} placeholder="Empty = 10 chapters per volume" onChange={(e) => setMapText(e.target.value)} />
          <span className="micro">Whole-number chapters only; extras like 31.5 join the volume of 31.</span>
        </label>
        {suggested && (
          <button type="button" className="reader-control small" onClick={() => setMapText(suggested.join(', '))}>Use default map</button>
        )}
        <fieldset className="settings-row">
          <legend className="sr-only">Reading options</legend>
          <label className="check"><input type="checkbox" checked={offset} onChange={(e) => setOffset(e.target.checked)} /> Offset spreads by one</label>
          <label className="check"><input type="checkbox" checked={direction === 'ltr'} onChange={(e) => setDirection(e.target.checked ? 'ltr' : 'rtl')} /> Left to right</label>
        </fieldset>
        <div className="settings-row">
          <button type="button" className="reader-control" onClick={rescan}>Rescan folder</button>
          <button type="button" className="reader-control" onClick={coversFromFolder} data-testid="covers-from-folder">Covers from folder&#8230;</button>
          <span className="micro" aria-live="polite">{message}</span>
        </div>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="settings-actions">
          {confirmRemove ? (
            <button type="button" className="reader-control danger" onClick={() => { removeSeries(series.id); onClose(); onRemoved() }}>
              Confirm remove
            </button>
          ) : (
            <button type="button" className="reader-control" onClick={() => setConfirmRemove(true)}>Remove from library</button>
          )}
          <button type="submit" className="button">Save</button>
        </div>
      </form>
    </Modal>
  )
}
