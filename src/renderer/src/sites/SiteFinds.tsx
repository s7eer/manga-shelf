/** What a search on one site found: as many pages of it as somebody scrolls through. */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { SourceInfo, SourceMangaSummary } from '../../../shared/sources'
import { webImageSrc } from '../state/sources'
import { LeanStrip } from '../strips/LeanStrip'
import { boneRows, wallRows, type Room, type Slot, type StripWork } from '../strips/strip-rows'
import { shortName } from './names'
import type { useReading } from './reading'
import { useSitePages } from './site-pages'
import { SiteTrouble, type TroubleCalls } from './SiteTrouble'
import { chapterNo } from './strip-of'
import { agoShort } from './words'

interface Props extends TroubleCalls {
  site: SourceInfo
  query: string
  /** Of a site that has comics too, only its novels. */
  onlyNovels: boolean
  room: Room
  reading: ReturnType<typeof useReading>
  onOpen(work: SourceMangaSummary): void
  onClear(): void
}

export function SiteFinds({ site, query, onlyNovels, room, reading, onOpen, onClear, ...calls }: Props) {
  const { pages, trouble, busy, showMore, retry } = useSitePages(site.id, query, onlyNovels ? 'novel' : undefined)
  const name = shortName(site.name), kind = onlyNovels ? 'novel' : 'series'
  const byKey = useMemo(() => new Map((pages?.items ?? []).map((work) => [`source-${work.sourceId}-${work.url}`, work])), [pages])
  const rows = useMemo(() => {
    const now = Date.now()
    const strips = [...byKey].map(([key, work]): StripWork => {
      const mine = reading.of(work.title, work.kind === 'novel'), said = [site.alsoNovels && !onlyNovels && work.kind === 'novel' ? 'Novel' : null, work.latestAt ? agoShort(work.latestAt, now) : null].filter(Boolean).join(', ')
      return { key, name: work.title, cover: work.thumbnail ? webImageSrc(work.thumbnail, 480) : null, workUrl: work.url, number: chapterNo(work.latestChapter), lines: mine ? [{ text: `You are at ${mine.chapter.label.replace(/^Chapter /, '')}`, mark: 'here' }] : said ? [{ text: said }] : [] }
    })
    return wallRows([{ key: 'found', known: strips, leads: false }], room, { more: pages?.more })
  }, [byKey, pages?.more, reading, room, site.alsoNovels, onlyNovels])
  const bones = useMemo(() => boneRows(room, 2).map(({ key, slots }) => ({ key, slots: slots.map((slot) => ({ ...slot, weight: 1, over: undefined })) })), [room])

  // The end comes near: the next page of what was found.
  const latest = useRef({ rows, more: false, showMore })
  latest.current = { rows, more: !!pages?.more && !busy && !trouble, showMore }
  const deep = useRef(-1)
  const goOn = useCallback(() => { const { rows, more, showMore } = latest.current; if (more && deep.current >= rows.length - 2) showMore() }, [])
  const onDrawn = useCallback((slots: readonly Slot[]) => { deep.current = Math.max(deep.current, latest.current.rows.findIndex((row) => row.slots === slots)); goOn() }, [goOn])
  useEffect(goOn, [goOn, pages, busy])

  return (
    <>
      {rows.map(({ key, slots }, at) => <LeanStrip key={key} slots={slots} room={room} later={at > 1} onDrawn={onDrawn} onOpen={({ key: one }) => onOpen(byKey.get(one)!)} />)}
      {busy && (pages ? bones.slice(1) : bones).map(({ key, slots }) => <LeanStrip key={key} slots={slots} room={room} onOpen={() => {}} />)}
      {pages && pages.items.length === 0 && (
        <div className="source-state">
          <p className="source-state-title">Nothing is called that</p>
          <p className="source-state-text">{`${name} has no ${kind} named like “${query}”. Try its Japanese or English name, or look on all sites.`}</p>
          <button type="button" className="reader-control" onClick={onClear}>Clear the search</button>
        </div>
      )}
      {trouble && <SiteTrouble site={site} trouble={{ message: trouble.error, ...(trouble.shut ? { shut: true } : {}), ...(trouble.movedTo ? { movedTo: trouble.movedTo } : {}), ...(trouble.certificate ? { certificate: true } : {}) }} onAgain={pages ? showMore : retry} {...calls} />}
    </>
  )
}
