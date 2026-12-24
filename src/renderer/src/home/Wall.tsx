/**
 * The other books, each with its chapter's number cut out of the black, so that one looks through it into the picture of
 * that work; and what came out, by day. A number to look through is a chapter that can be read now, a white one is still ahead.
 */
import { useMemo, useRef } from 'react'
import { nextUp, type NextUp } from '../../../shared/next-up'
import type { Library, Series } from '../../../shared/types'
import { isShelved } from '../../../shared/web-series'
import { cssVars } from '../components/common'
import { COVER } from '../components/SitePicture'
import { goOnRoute, workRoute } from '../library/work-route'
import { useWorkCover } from '../pdf/thumbnails'
import { readSet, useLibrary } from '../state/library'
import { useNav, type Route } from '../state/nav'
import { webImageSrc } from '../state/sources'
import { APART, clockOf, dayOf, daysAgo, DIGIT, inkOf, shortNumber as numberOf, shortTitle, wallOf, type Size } from './day-page'
import { sideOf, sidesOf, type Side } from './framing'
import { homeNews, isOpenNow, type HomeNews } from './home-news'
import { useArt, useMissingArt, useSeen, type Art } from './key-art'
import { lightFor } from './number-light'
import { placeOf } from './place'
import { Fresh, Strokes } from './Ticks'

interface Book { series: Series; next: NextUp; readAt: number; no: string | null; news: HomeNews | null }

/** Lines the list has at most. */
const LINES = 5
/** Works that are looked at for the wall: more than ever stand there. */
const MOST_BOOKS = 9

/** The works that were read last, without the one in front and without those that are read to their end. */
function booksOf(library: Library, lead: string | undefined): Book[] {
  return library.series
    .filter((series) => series.id !== lead && library.progress[series.id])
    .sort((a, b) => library.progress[b.id].updatedAt - library.progress[a.id].updatedAt)
    .flatMap((series): Book[] => {
      const next = nextUp(series, library.progress[series.id], readSet(library, series.id))
      return next && next.step !== 'done' && next.step !== 'start' ? [{ series, next, readAt: library.progress[series.id].updatedAt, no: shortNo(next), news: null }] : []
    })
    .slice(0, MOST_BOOKS)
}
/** In digits only so many letters can be told apart. */
const shortNo = ({ chapter }: NextUp): string | null => { const no = numberOf(chapter); return no && no.length <= 7 ? no : null }

const artVars = (art: Pick<Art, 'url' | 'ratio' | 'x' | 'y'> | null): Record<string, string | number> => (art
  ? { '--art': `url("${art.url}")`, '--ar': art.ratio, '--fx': (art.x / 100).toFixed(3), '--fy': (art.y / 100).toFixed(3) }
  : { '--ar': 4.75, '--fx': 0.5, '--fy': 0.5 })
/** The light a number needs over its own piece of the picture. */
function lightVars(art: Art | null, no: string | null, { wide, high, size }: Size, side: Side): Record<string, string> {
  if (!art || !no) return {}
  const digits = { count: no.length, wide: size * inkOf(no), high: size * DIGIT }
  const { raise, dodge } = lightFor(art, art.ratio, side, wide, high, digits.wide + APART, digits)
  return { '--raise': raise, '--dodge': `${dodge}%` }
}

function Tile({ book, size, side, turn, now }: { book: Book; size: Size; side: Side; turn: number; now: number }) {
  const { navigate } = useNav()
  const { removeSeries } = useLibrary()
  const { series, next, no, news, readAt } = book
  const { zoom, flip, x, y } = side
  const ref = useRef<HTMLButtonElement>(null)
  const art = useArt(series, useWorkCover(series, ref))
  const ink = no ? inkOf(no) : 0
  const place = placeOf(next)
  const large = turn === 0
  const came = news && <><Fresh />{`New ${daysAgo(news.time, now) < 2 ? dayOf(news.time, now).toLowerCase() : `on ${dayOf(news.time, now)}`}, ${clockOf(news.time)}`}</>
  const name = <strong dir="auto">{shortTitle(series.title)}</strong>
  const inside = `${place.inside.charAt(0).toUpperCase()}${place.inside.slice(1)}`
  return (
    <div className="recent-entry" style={cssVars({ '--u': `var(--${size.column})`, '--wide': size.wide.toFixed(4) })}>
      <button
        ref={ref} type="button" className={`tile${large ? ' is-large' : ''}${flip ? ' is-flipped' : ''}${no ? '' : ' has-no-number'}`} title={series.title}
        data-focus-key={`recent-${series.id}`} aria-label={`${series.title}, ${place.chapter}, ${place.inside}`} onClick={() => navigate(goOnRoute(series, next), { focusKey: `recent-${series.id}` })}
        style={cssVars({ ...artVars(art && { ...art, x, y }), ...lightVars(art, no, size, side), '--high': size.high.toFixed(4), '--size': size.size.toFixed(4), '--em': ink.toFixed(4), '--zoom': zoom.toFixed(2), '--turn': turn })}
      >
        <span className={`pic${art ? ' is-there' : ''}`} aria-hidden="true">
          <span className="pic-art">{art && <img src={art.url} alt="" draggable={false} />}</span>
          {no && <span className="pic-dark"><span className="pic-no">{no}</span></span>}
        </span>
        <span className="cap">
          {place.ticks && no ? <Strokes {...place.ticks} most={Math.max(6, Math.round(ink * 32))} /> : <span className="strokes" />}
          <span className="cap-words">
            {name}
            <small>{came || (large || !no ? `${place.chapter}, ${place.inside}` : inside)}</small>
          </span>
          {large && <small className="cap-when">{came ? '' : `${dayOf(readAt, now)}${daysAgo(readAt, now) < 7 ? `, ${clockOf(readAt)}` : ''}`}</small>}
        </span>
      </button>
      {!isShelved(series) && (
        <button type="button" className="recent-remove" aria-label={`Remove ${series.title} from Home`} title="Remove from Home" onClick={() => removeSeries(series.id)}><span aria-hidden="true">&#215;</span></button>
      )}
    </div>
  )
}

/** The newer it is, the larger it stands. */
const freshness = (days: number): number => [1, 0.84][days] ?? 0.72

/** What came out: the number, the day, how far away it is. A press goes on from the reader's own place, never to a chapter that would spoil something. */
function Strip({ news, onWall, since, now }: { news: HomeNews; onWall: boolean; since: number; now: number }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const { series, page } = news
  const ref = useRef<HTMLButtonElement>(null)
  const art = useArt(series, useNewsCover(news, ref))
  const next = series && nextUp(series, library.progress[series.id], readSet(library, series.id))
  const route: Route | null = series && next && next.step !== 'start' ? goOnRoute(series, next) : series ? workRoute(series) : page && { name: 'source-manga', sourceId: page.sourceId, url: page.url }
  const days = daysAgo(news.time, now)
  const at = next && next.step !== 'start' ? numberOf(next.chapter) ?? placeOf(next).chapter : null
  // Where the face is on the page already, the list shows the other end.
  const [x, y, close = onWall ? 1.6 : 1.25] = art ? (onWall ? art.far : [art.x, art.y]) : [50, 50]
  const far = art ? (onWall ? art.x : art.far[0]) : 50
  const words = [news.count > 1 ? `${news.count} new` : '', at ? `you are at ${at}` : series ? 'not started' : 'followed'].filter(Boolean).join(', ')
  return (
    <button
      ref={ref} type="button" className="came" title={news.title} data-focus-key={`fresh-${news.key}`} data-testid="home-news" onClick={() => route && navigate(route, { focusKey: `fresh-${news.key}` })}
      style={cssVars({ ...artVars(art && { ...art, x, y }), '--fresh': freshness(days), '--zoom': close, '--far': far / 100 })}
    >
      <span className={`pic${art ? ' is-there' : ''}`} aria-hidden="true"><span className="pic-art">{art && <img src={art.url} alt="" draggable={false} />}</span></span>
      <b className="came-no" aria-hidden="true">{news.no && news.no.length <= 5 ? news.no : ''}</b>
      <span className="came-words">
        <span className="came-day">{news.time > since && <Fresh />}<b>{dayOf(news.time, now)}</b> <small>{clockOf(news.time)}</small></span>
        <strong dir="auto">{shortTitle(news.title)}</strong>
        <span className="sr-only">{news.label} is out.</span>
        <small>{words.charAt(0).toUpperCase() + words.slice(1)}</small>
      </span>
    </button>
  )
}
/** The cover of a work in the library, or the one its site shows. */
function useNewsCover({ series, thumbnail }: HomeNews, ref: React.RefObject<HTMLButtonElement | null>): string | null {
  const own = useWorkCover(series ?? NOBODY, ref)
  return series ? own : thumbnail && webImageSrc(thumbnail, COVER.large)
}
const NOBODY = { id: '', title: '', rootPath: '', chapters: [], volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 0 } as Series

const COUNTS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six']

export function Wall({ lead, now }: { lead: Series; now: number }) {
  const { library } = useLibrary()
  const { navigate } = useNav()
  const news = useMemo(() => homeNews(library, now), [library.news, library.followed, library.series, library.progress, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const books = useMemo(() => booksOf(library, lead.id), [library.series, library.progress, library.read, lead.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const since = library.progress[lead.id]?.updatedAt ?? 0
  const seen = useSeen()

  // A new chapter that can be read now comes first and large. Then the books, by when they were put down.
  const open = news.flatMap((entry): Book[] => {
    if (!entry.series || entry.series.id === lead.id) return []
    const next = nextUp(entry.series, library.progress[entry.series.id], readSet(library, entry.series.id))
    return next && next.step !== 'start' && isOpenNow(entry, next) ? [{ series: entry.series, next, readAt: library.progress[entry.series.id]?.updatedAt ?? 0, no: shortNo(next), news: entry }] : []
  })
  const isLarge = new Set(open.map(({ series }) => series.id))
  const waiting = news.filter((entry) => !entry.series || !isLarge.has(entry.series.id))
  const list = waiting.slice(0, LINES)
  const wall = wallOf([...open, ...books.filter(({ series }) => !isLarge.has(series.id))], list.length)
  const tiles = [...(wall.first ? [wall.first] : []), ...wall.pair, ...wall.beside]
  const standing = new Set([lead.id, ...tiles.map(({ one }) => one.series.id)])
  useMissingArt([lead, ...tiles.map(({ one }) => one.series), ...list.flatMap(({ series }) => series ?? [])])

  if (!tiles.length && !list.length) return null
  const fresh = news.filter((entry) => entry.time > since).reduce((sum, entry) => sum + entry.count, 0)
  const wide = Math.max(0.6, ...list.map((entry) => (entry.no && entry.no.length <= 5 ? inkOf(entry.no) : 0) * freshness(daysAgo(entry.time, now))))
  // No two numbers stand side by side: the two books on one line, and what stands beside them in the other column.
  const places = tiles.map(({ one, size }) => ({ one, size, seen: seen(one.series), black: one.no ? size.size * inkOf(one.no) + APART : 0 }))
  const sides = new Map<Book, Side>(places.map((place) => [place.one, sideOf(place.seen, place.size.wide, place.size.high, place.black)]))
  const of = (tile: { one: Book } | null | undefined) => places.find((place) => place.one === tile?.one)
  for (const [left, right] of [[wall.pair[0], wall.pair[1]], [wall.first, wall.beside[0]]]) {
    const [a, b] = [of(left), of(right)]
    if (a?.black && b?.black) sidesOf(a, b).forEach((side, i) => sides.set([a, b][i].one, side))
  }
  // The one before it stays as it is: it has made room for its own neighbour.
  const [before, last] = [of(wall.pair.at(-1)), of(wall.beside[1])]
  if (last?.black && before?.black && sides.get(before.one)!.flip) sides.set(last.one, sideOf(last.seen, last.size.wide, last.size.high, last.black, true))
  const draw = ({ one, size }: { one: Book; size: Size }) => <Tile key={one.series.id} book={one} size={size} side={sides.get(one)!} turn={tiles.findIndex((tile) => tile.one === one)} now={now} />
  return (
    <section className={`wall recent${wall.first ? '' : ' has-no-books'}${list.length ? ' has-news' : ''}`} aria-labelledby="wall-title">
      <h2 className="sr-only" id="wall-title">Next up</h2>
      {wall.first && (
        <div className="wall-left">
          {draw(wall.first)}
          {wall.pair.length > 0 && <div className="pair">{wall.pair.map(draw)}</div>}
        </div>
      )}
      <div className="wall-right">
        {wall.beside.map(draw)}
        {list.length > 0 && (
          <>
            <div className="came-top"><h2>New chapters</h2><p>{fresh ? <><Fresh />{COUNTS[fresh] ?? fresh} since you closed the book</> : 'None since you closed the book'}</p></div>
            <div className="came-list" data-n={list.length} style={cssVars({ '--em': wide.toFixed(3) })}>
              {list.map((entry) => <Strip key={entry.key} news={entry} onWall={!!entry.series && standing.has(entry.series.id)} since={since} now={now} />)}
            </div>
            {waiting.length > list.length && <button type="button" className="came-more" onClick={() => navigate({ name: 'sources' })}>{waiting.length - list.length} more this week</button>}
          </>
        )}
      </div>
    </section>
  )
}
