import { useEffect, useRef, useState } from 'react'
import { anilistAuthorLine, anilistStatusLabel, mediaFromMetadata, type AniListMedia } from '../../../shared/anilist'
import { presentError } from '../../../shared/errors'
import type { Series } from '../../../shared/types'
import { aniListQuery } from '../state/anilist-query'
import { hasBackend, useLibrary } from '../state/library'
import { plural } from './common'
import { DialogHead, Modal } from './Modal'
import { showNotice } from './Notices'

/** What tells works of one name apart: when, how long, and most of all by whom. */
const factsOf = (media: AniListMedia): string => [
  media.startYear,
  media.format === 'ONE_SHOT' ? 'One-shot' : 'Manga',
  media.chapters ? plural(media.chapters, 'chapter') : null,
  anilistStatusLabel(media.status),
  media.averageScore !== null ? `${media.averageScore}%` : null
].filter(Boolean).join(' · ')

/**
 * The manual "Choose the right AniList entry" picker. Opened from a low-confidence notice or from Series settings, it
 * applies the chosen entry (confidence 100). AniList may know the work under another name, so the name can be typed.
 */
export function AniListPickerDialog({ seriesId, open, onClose }: { seriesId: string | null; open: boolean; onClose: () => void }) {
  const { library, applyAniListInfo } = useLibrary()
  const series = seriesId ? library.series.find((entry) => entry.id === seriesId) : undefined
  const [candidates, setCandidates] = useState<AniListMedia[]>([])
  const [wanted, setWanted] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  /** Only the last search counts: a slow one can end after another name was typed. */
  const turn = useRef(0)

  /** Looks for a name (at first the title), or for the title anew when nothing else was typed. */
  const load = async (target: Series, name: string, force: boolean) => {
    if (!hasBackend()) return
    const mine = ++turn.current
    const query = aniListQuery(target)
    const isTitle = name === query.title
    setBusy(true)
    setMessage(force ? 'Searching AniList…' : 'Looking up AniList…')
    try {
      // Nothing is taken over yet, so no cover is fetched for the first one that is found.
      const result = await window.mangaShelf.lookupAniList({ ...query, ...(isTitle ? {} : { title: name, folderName: undefined }), hasCustomCovers: true, now: undefined, force })
      if (mine !== turn.current) return
      if (!result.ok) {
        setCandidates([])
        setMessage(result.message)
        return
      }
      const { match, candidates: found } = result.value
      const list = found.length ? found : match ? [mediaFromMetadata(match)] : []
      setCandidates(list)
      setMessage(list.length ? '' : `AniList has no manga called “${name}”. Try another name, or paste the address of its page there.`)
    } catch (error) {
      if (mine !== turn.current) return
      setCandidates([])
      setMessage(presentError(error).message)
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }

  useEffect(() => {
    turn.current++
    setCandidates([])
    setMessage('')
    setBusy(false)
    if (!open || !series) return
    const { title } = aniListQuery(series)
    setWanted(title)
    void load(series, title, false)
    // Only when the dialog opens or points at another series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seriesId])

  const choose = async (candidate: AniListMedia) => {
    if (!series || !hasBackend()) return
    setBusy(true)
    setMessage('Saving…')
    const before = series.anilist
    try {
      const result = await window.mangaShelf.chooseAniListEntry(aniListQuery(series), candidate.id)
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      if (!result.value.match) {
        setMessage('That entry could not be read from AniList. Try again.')
        return
      }
      const { match: { cover, ...metadata }, written } = result.value
      applyAniListInfo(series.id, metadata, cover)
      // What the app wrote for the wrong entry stays in their list: only they know whether it stood there before.
      if (written && before?.id === written.mediaId) {
        showNotice(`AniList info updated. “${before.title}” is still in your list on AniList, at chapter ${written.progress}.`, [{ label: 'Open it there', run: () => window.mangaShelf.openExternal(before.siteUrl) }])
      } else showNotice('AniList info updated.')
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
      <form className="field" role="search" onSubmit={(event) => { event.preventDefault(); if (series && wanted.trim()) void load(series, wanted.trim(), true) }}>
        <input type="text" data-first-focus aria-label="Name on AniList" placeholder="Name on AniList" dir="auto" autoComplete="off" spellCheck={false} maxLength={200}
          value={wanted} onChange={(event) => setWanted(event.target.value)} data-testid="anilist-search-name" />
        <button type="submit" className="reader-control small" disabled={busy || !wanted.trim()} data-testid="anilist-search-again">Search</button>
      </form>
      {message && <p className={busy ? 'micro' : 'dialog-error'} role="status" data-testid="anilist-picker-message">{message}</p>}
      <ul className="anilist-candidates" data-testid="anilist-candidates">
        {candidates.map((candidate) => (
          <li key={candidate.id} className="anilist-candidate-row" data-testid="anilist-candidate">
            <button type="button" className="anilist-candidate" disabled={busy} aria-current={candidate.id === series?.anilist?.id || undefined}
              onClick={() => void choose(candidate)} data-testid={`anilist-pick-${candidate.id}`}>
              <span className="anilist-candidate-title"><bdi>{candidate.title}</bdi>{candidate.id === series?.anilist?.id && <span className="micro"> (now)</span>}</span>
              {anilistAuthorLine(candidate) && <span className="micro"><bdi>{anilistAuthorLine(candidate)}</bdi></span>}
              <span className="micro">{factsOf(candidate)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="settings-row">
        <button type="button" className="reader-control small" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}
