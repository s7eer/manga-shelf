/** Where a work is: each site in one line with the chapters it has, as strokes. A press reads it there from now on, or opens its page. */
import { useMemo, useRef, useState, type FormEvent } from 'react'
import type { SourceInfo, SourceMangaSummary } from '../../../shared/sources'
import { shortName, siteAt } from '../sites/names'
import { useNav } from '../state/nav'
import type { WorkPlaces } from '../state/work-places'
import { ChapterRuler } from '../strips/ChapterRuler'
import { placeAt } from '../strips/chapter-ruler'
import { chaptersThere, siteWords } from './chapter-line'
import { namesOfSites, spokenLanguage } from './page-words'
import { inOrder, type KnownPlace } from './places'

interface Props {
  /** The page that is open. */
  url: string
  places: WorkPlaces
  sources: SourceInfo[]
  /** The last chapter of the work, and the number of the one the reader is at. */
  last: number
  at: number | null
  /** How much of that chapter is read, where it was only begun. */
  inside?: number
  /** The language it is read in, and the chapter to go on with. */
  wish: { language: string; next: number | null }
  /** The page of the site it is read on. */
  readOn: string
  /** Where it was read before. */
  before: string | undefined
  /** The site of this page does not answer. */
  isSilent: boolean
  /** That site, as long as nobody knows what it has: its line keeps its place at the head. */
  unknown: { name: string; language: string | null } | null
  /** The line that is being opened. */
  busy: string | null
  /** Somebody came here to change the site. */
  isAsked: boolean
  onChoose(place: KnownPlace): void
  onAlike(source: SourceInfo, item: SourceMangaSummary): void
}

export function WhereElse({ url, places: { places, alike, silent, state, asks, look }, sources, last, at, inside, wish, readOn, before, isSilent, unknown, busy, isAsked, onChoose, onAlike }: Props) {
  // Who came first stays where it is; what comes later stands behind it.
  const order = useRef<string[]>([])
  const lines = useMemo(() => {
    const own = places.filter((place) => place.url === url), others = places.filter((place) => place.url !== url)
    order.current.push(...inOrder(others.filter((place) => !order.current.includes(place.url)), wish).map((place) => place.url))
    // The site it is read on comes right after the one that is open.
    const [mine, rest] = [others.filter((place) => place.url === readOn), others.filter((place) => place.url !== readOn)]
    return [...own, ...mine, ...order.current.flatMap((page) => rest.find((place) => place.url === page) ?? [])]
  }, [places, url, readOn]) // eslint-disable-line react-hooks/exhaustive-deps
  const others = lines.length - Number(lines.some((place) => place.url === url))
  // Nobody else could have it, or nobody can be asked.
  if (!others && !isAsked && (!asks || (state === 'waiting' && !navigator.onLine))) return null
  const nobody = !others && !asks, waits = !others && !nobody && (state === 'waiting' || state === 'looking'), none = !others && state === 'done', isUnknown = unknown && !lines.some((place) => place.url === url)
  return (
    <section className="site-work-places" aria-labelledby="site-work-places-title" data-testid={isAsked ? 'change-site' : 'other-sites-list'}>
      <h2 id="site-work-places-title" tabIndex={-1}>{isAsked ? 'Where do you want to read it?' : none && !silent.length ? 'Nowhere else' : 'Where else it is'}</h2>
      <p className="sr-only" role="status">{state === 'waiting' ? '' : state === 'done' ? (others ? `Also on ${others} ${others === 1 ? 'site' : 'sites'}` : silent.length ? (asks > 0 && silent.length >= asks ? 'No other site answered' : 'None of those that answered has it') : 'None of your other sites has it') : 'Looking on your other sites'}</p>
      {isUnknown && !none && <div className={`site-line${isSilent ? ' is-silent' : ''}`} aria-current="true"><b><bdi>{unknown.name}</bdi>{unknown.language && <small>{spokenLanguage(unknown.language)}</small>}</b>{isSilent ? <span /> : <span className="bone" />}<em /></div>}
      {(!none || isSilent) && lines.map((place) => (
        <Line key={place.url} place={place} name={siteAt(sources, place)} last={last} at={at} inside={inside} isOwn={place.url === url} isRead={place.url === readOn} wasRead={place.url === before} isSilent={isSilent && place.url === url} isBusy={busy === place.url} isHere={sources.some(({ id }) => id === place.sourceId)} onChoose={onChoose} />
      ))}
      {waits && Array.from({ length: 4 }, (_, i) => <div key={i} className="site-line is-bone" aria-hidden="true"><span className="bone" /><span className="bone" /><span className="bone" /></div>)}
      {none && alike.length > 0 && (
        <>
          <h3>Called alike</h3>
          {alike.map(({ source, item }) => (
            <button key={item.url} type="button" className="site-line is-alike" data-testid="other-alike" disabled={busy !== null} onClick={() => onAlike(source, item)}>
              <b><bdi>{shortName(source.name)}</bdi></b><bdi>{item.title}</bdi><em>{busy === item.url ? 'Opening' : ''}</em>
            </button>
          ))}
        </>
      )}
      {state === 'done' && silent.length > 0 && (
        <p className="site-work-silent" data-testid="silent-sites">No answer from {namesOfSites(silent.map(({ name }) => shortName(name)))} <button type="button" className="link-button" onClick={() => look()}>Ask again</button></p>
      )}
      {none && !nobody && <OtherName onLook={look} />}
      {nobody && <NobodyToAsk />}
    </section>
  )
}

interface LineProps {
  place: KnownPlace
  name: string
  last: number
  at: number | null
  inside: number | undefined
  isOwn: boolean
  isRead: boolean
  wasRead: boolean
  isSilent: boolean
  isBusy: boolean
  /** Its site is among one's own. */
  isHere: boolean
  onChoose(place: KnownPlace): void
}

function Line({ place, name, last, at, inside, isOwn, isRead, wasRead, isSilent, isBusy, isHere, onChoose }: LineProps) {
  const { has, count, language } = place
  // One that counts anew in every season stands on a line of its own.
  const chapters = useMemo(() => chaptersThere(has ?? [[1, Math.max(1, count)]], has ? last : count), [has, count, last])
  const stands = useMemo(() => (has && at !== null ? placeAt(chapters, at, inside) : null), [has, at, inside, chapters])
  const words = has ? siteWords(chapters) : `${count} chapter${count === 1 ? '' : 's'}`
  const line = (
    <>
      <b><bdi>{name}</bdi>{(isHere || language !== 'multi') && <small>{spokenLanguage(language)}</small>}{isRead && <i aria-hidden="true" />}</b>
      <ChapterRuler look="line" chapters={chapters} place={stands} label={name} />
      <em>{isBusy ? 'Opening' : words}{wasRead && <small>Read before</small>}</em>
    </>
  )
  const looks = `site-line${isRead ? ' is-read' : ''}${isSilent ? ' is-silent' : ''}`
  return isOwn ? <div className={looks} aria-current="true">{line}</div>
    : <button type="button" className={looks} data-testid="other-site" data-focus-key={`site ${place.url}`} disabled={isBusy} onClick={() => onChoose(place)}>{line}</button>
}

/** There is no other site that could have it. */
function NobodyToAsk() {
  const { navigate } = useNav()
  return <p className="site-work-further"><button type="button" className="reader-control small" data-testid="add-another" onClick={() => navigate({ name: 'sources' })}>Add another site</button></p>
}

/** None of the sites knows it by this name. */
function OtherName({ onLook }: { onLook(name: string): void }) {
  const [open, setOpen] = useState(false), [name, setName] = useState('')
  const submit = (event: FormEvent): void => { event.preventDefault(); if (name.trim()) onLook(name) }
  if (!open) return <p className="site-work-further"><button type="button" className="reader-control small" data-testid="other-name" onClick={() => setOpen(true)}>Look under another name</button></p>
  return (
    <form className="field site-work-other" onSubmit={submit}>
      <input type="search" dir="auto" value={name} placeholder="Another name" aria-label="Another name of this series" autoFocus autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
      <button type="submit" className="reader-control small" disabled={!name.trim()}>Look</button>
    </form>
  )
}
