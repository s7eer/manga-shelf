/**
 * One search over every site: the work that fits best stands large, with every site that has it and the chapters each of them
 * has, and the others in strips below. Nothing changes its place once most sites have answered (found-order.ts).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apart } from '../../../shared/apart'
import type { SourceInfo } from '../../../shared/sources'
import type { AllSitesSearch } from '../state/all-sites'
import type { FoundWork } from '../state/all-sites-merge'
import { scrollBehavior } from '../state/motion'
import { useNav } from '../state/nav'
import { useNetworkReturn } from '../state/network'
import { webImageSrc } from '../state/sources'
import { LeanStrip } from '../strips/LeanStrip'
import { wallRows, type StripWork } from '../strips/strip-rows'
import { useRoom } from '../strips/useRoom'
import { BestWork } from './BestWork'
import { SpreadBones } from './FoundSpread'
import { spreadOf } from './found-spread'
import { listedOf } from './listed'
import { shortName, silentNames } from './names'
import type { Reading, useReading } from './reading'
import { chapterNo } from './strip-of'

interface Props {
  found: AllSitesSearch
  sources: SourceInfo[]
  reading: ReturnType<typeof useReading>
  onClear(): void
  /** Stands under a search that found nothing, unless nobody answered: then it could not be opened either. */
  meanwhile?: ReactNode
}

/** All a work is called on its sites. */
const namesOf = (work: FoundWork): string[] => [...new Set([work.title, ...work.places.flatMap(({ title, names }) => [title, ...(names ?? [])])])]
/** The same work in the library: read at one of these addresses, or under one of these names. */
const readingOf = (work: FoundWork, reading: Props['reading']): Reading | undefined =>
  reading.onSites.find(({ series }) => work.places.some(({ url }) => url === series.web!.url)) ?? namesOf(work).flatMap((name) => reading.of(name, work.novel) ?? [])[0]

/** What the page keeps free at its right edge (--out in styles/found.css). */
const endOf = (window: number): number => Math.min(44, Math.max(20, window * 0.03))
/** Where the chosen work stood, the one that was large stands now: for so long the second half of a double click does not bring it back. */
const TWICE_MS = 500

/** Without a connection, or where every site keeps silent. */
const isUnheard = ({ failed, asked }: AllSitesSearch): boolean => asked > 0 && failed.length >= asked

/** Nothing to show. Is there no such work, or did nobody answer? */
function NothingFound({ found, onClear }: Pick<Props, 'found' | 'onClear'>) {
  const { failed, asked } = found, nobody = isUnheard(found)
  return (
    <div className="found-nothing" role={failed.length ? 'alert' : undefined} data-testid="found-nothing">
      <p>{!asked ? 'None of your sites can be searched.' : nobody ? 'Without a connection, what you have read or saved before still opens.' : 'Try its Japanese or English name, or a part of it.'}</p>
      <div className="found-goes">
        {nobody ? <button type="button" className="button" data-testid="search-again" onClick={found.again}>Try again</button> : (
          <>
            <button type="button" className="button" onClick={onClear}>Clear the search</button>
            {failed.length > 0 && <button type="button" className="reader-control" data-testid="search-again" onClick={found.again}><span>Ask <bdi>{silentNames(failed)}</bdi> again</span></button>}
          </>
        )}
      </div>
    </div>
  )
}

export function FoundWorks({ found, sources, reading, onClear, meanwhile }: Props) {
  const { navigate } = useNav()
  const { turn, best, others, still, waiting, choose } = found
  const [box, room] = useRoom<HTMLDivElement>()
  const end = endOf(window.innerWidth), names = useMemo(() => (best ? namesOf(best) : []), [best])
  useNetworkReturn(!waiting.length && found.failed.length > 0, found.again)

  const rows = useMemo(() => {
    const strips = others.map((work): StripWork => {
      const mine = readingOf(work, reading), [first, ...rest] = work.places
      const where = `${apart(shortName(sources.find(({ id }) => id === first.sourceId)?.name ?? ''))}${rest.length ? ` +${rest.length}` : ''}`
      return {
        key: `found-${work.key}`, name: work.title, cover: work.thumbnail && webImageSrc(work.thumbnail, 480), workUrl: first.url, number: chapterNo(first.latestChapter),
        lines: [...(mine ? [{ text: mine.chapter.label, mark: 'here' as const }] : []), { text: work.novel ? `Novel, ${where}` : where }]
      }
    })
    return wallRows([{ key: 'also', known: strips, leads: false, fills: 'gap' }], room, { more: waiting.length > 0 })
  }, [others, reading, sources, room, waiting.length])

  /** A work on one site opens there; one on several is brought up large, to choose the site. */
  const [chosen, setChosen] = useState<string | null>(null), since = useRef(-Infinity)
  const open = ({ key }: StripWork): void => {
    const work = others.find((one) => `found-${one.key}` === key)
    if (performance.now() - since.current < TWICE_MS) return
    if (work?.places.length === 1) return navigate({ name: 'source-manga', sourceId: work.places[0].sourceId, url: work.places[0].url, listed: listedOf(work) })
    if (!work) return
    since.current = performance.now()
    choose(work.key)
    setChosen(work.key)
    window.scrollTo({ top: 0, behavior: scrollBehavior() })
  }
  useEffect(() => {
    if (!chosen || best?.key !== chosen) return
    box.current?.querySelector<HTMLElement>('.found-name')?.focus({ preventScroll: true })
    setChosen(null)
  }, [chosen, best?.key, box])

  const done = !waiting.length, bones = useMemo(() => spreadOf('One name', room, end), [room, end])
  return (
    <div ref={box} className={`found-page${bones.narrow ? ' is-narrow' : ''}`}>
      {best ? <BestWork key={`${turn} ${best.key}`} work={best} found={found} sources={sources} mine={readingOf(best, reading)} names={names} room={room} end={end} /> : !done && !still && <SpreadBones plan={bones} />}
      {!best && done && <NothingFound found={found} onClear={onClear} />}
      {rows.length > 0 && still && (best || done) && (
        <section className="found-also" aria-labelledby="found-also-title">
          <h3 id="found-also-title">{best ? 'Also found' : 'The sites offered these'}</h3>
          {rows.map(({ key, slots }, at) => <LeanStrip key={key} slots={slots} room={room} later={at > 1} even onOpen={open} />)}
        </section>
      )}
      {!best && done && !rows.length && !isUnheard(found) && meanwhile}
    </div>
  )
}
