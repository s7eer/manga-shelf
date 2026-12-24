/** Works learn what they are from AniList, quietly. */
import { useEffect, useRef } from 'react'
import { betterKind, isNovel, kindFromCountry } from '../../../shared/kinds'
import { hasBackend, useLibrary } from '../state/library'

/** After the start, when the covers and the works on sites had their turn. */
const DELAY_MS = 12_000

export function useKinds(): void {
  const { library, ready, learnKind, updateSeries, seriesById } = useLibrary()

  // Whatever brought AniList's information, a lookup or a choice in the picker: it says where the work comes from.
  useEffect(() => {
    for (const series of library.series) {
      const kind = kindFromCountry(series.anilist?.more?.country)
      if (!kind || isNovel(series)) continue
      const known = series.workKind
      const better = betterKind(known, { kind, from: 'anilist' })
      if (better?.kind !== known?.kind || better?.from !== known?.from) learnKind(series.id, { kind, from: 'anilist' })
    }
  }, [library.series, learnKind])

  // Works that were looked up before the app asked for it: ten in one request, once.
  const latest = useRef(library)
  latest.current = library
  useEffect(() => {
    if (!ready || !hasBackend()) return
    const timer = window.setTimeout(async () => {
      const due = latest.current.series.filter((series) => series.anilist && !series.anilist.more && !isNovel(series))
      if (!due.length || (await window.mangaShelf.getSettings().catch(() => null))?.autoLookupOnline === false) return
      const answer = await window.mangaShelf.getAniListMore([...new Set(due.map((series) => series.anilist!.id))]).catch(() => null)
      if (!answer?.ok) return
      for (const { id } of due) {
        const anilist = seriesById(id)?.anilist
        const more = anilist && answer.value[String(anilist.id)]
        if (more) updateSeries(id, { anilist: { ...anilist, more } })
      }
    }, DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [ready, seriesById, updateSeries])
}
