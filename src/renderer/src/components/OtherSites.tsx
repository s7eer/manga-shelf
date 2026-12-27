/** "Find on other sites": where else this work is, and the same chapter there. A work of the library can be read there from now on. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { languageName } from '../../../shared/languages'
import { planMove } from '../../../shared/move-work'
import { hasNovels, type SourceId, type SourceInfo, type SourceMangaDetails } from '../../../shared/sources'
import { namesOf } from '../library/work-facts'
import { LANGUAGE_NAME, shortName } from '../sites/names'
import { useLibrary } from '../state/library'
import { useNav } from '../state/nav'
import { useOtherSites } from '../state/all-sites'
import { useSourceList } from '../state/sources'
import { useOpenWebChapter } from '../state/web-library'
import { plural } from './common'
import { MoveDialog, type MoveTarget } from './MoveDialog'

interface Props {
  sourceId: SourceId
  /** The page of the work that is open. */
  url: string
  title: string
  /** What else its site calls it. */
  names?: readonly string[]
  /** The chapter to look for; null on a work's page. */
  chapter: number | null
  novel?: boolean
  /** Beside small buttons. */
  small?: boolean
  /** Its page is gone from its site: it may stand there under another address. */
  gone?: boolean
  /** Look at once: somebody came here for this. */
  start?: boolean
  /** Somebody asked. */
  onLook?(): void
  /** The chapter of the reader that did not open, and the page that was wanted. */
  wanted?: { chapterUrl: string; page: number }
}

/** Where nothing was found: a site that did not answer has not said no. */
function nothingWords(silent: SourceInfo[], asked: number, alike: boolean): string {
  if (silent.length === asked) return 'Your other sites did not answer.'
  return `None of your other sites has it.${silent.length ? ` No answer from ${silentNames(silent)}.` : ''}${alike ? ' These are called alike:' : ''}`
}
const silentNames = (silent: SourceInfo[]): string => silent.map((source) => shortName(source.name)).join(', ')

const NO_NAMES: readonly string[] = []

export function OtherSites({ sourceId, url, title, names = NO_NAMES, chapter, novel = false, small = false, gone = false, start = false, onLook, wanted }: Props) {
  const { library } = useLibrary()
  const { sources, loading } = useSourceList()
  const { navigate } = useNav()
  const openWebChapter = useOpenWebChapter()
  const [target, setTarget] = useState<MoveTarget | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const series = library.series.find((entry) => entry.web?.url === url)
  /** It is read or followed there: then it can go to another site with all that belongs to it. */
  const known = !!series || library.followed.some((entry) => entry.url === url)
  // A novel is looked for among novels, a manga among manga: they often have the same name. Its own site may have it under another address.
  const ownToo = gone || start
  const fit = useMemo(() => sources.filter((source) => source.hasSearch && !source.closed && (ownToo || source.id !== sourceId) && (novel ? hasNovels(source) : !source.novels)), [sources, ownToo, sourceId, novel])
  const language = sources.find((source) => source.id === sourceId)?.language
  const wish = useMemo(() => ({ title, names: [...names, ...(series ? namesOf(series) : [])], chapter, language, novel, url, before: series?.web?.before }), [title, names, series, chapter, language, novel, url])
  const { places, alike, silent, state, look } = useOtherSites(fit, wish)
  const started = useRef(false)
  useEffect(() => {
    if (!start || started.current || !fit.length) return
    started.current = true
    look()
  }, [start, fit, look])
  if (!loading && !fit.length) return null
  if (state === 'idle') {
    return <button type="button" className={`reader-control${small ? ' small' : ''}`} data-testid="other-sites" onClick={() => { onLook?.(); look() }}>{chapter === null ? 'Find on other sites' : `Find chapter ${chapter} on another site`}</button>
  }

  const sameIn = (work: SourceMangaDetails) => (chapter === null ? undefined : work.chapters.find((entry) => entry.number === chapter && !entry.locked))
  /** Its page there, or the same chapter in the reader: everything here stays as it is. */
  const open = ({ source, work }: MoveTarget): void => {
    const same = sameIn(work)
    if (!same || !openWebChapter(work, same.url, 1, true)) navigate({ name: 'source-manga', sourceId: source.id, url: work.url })
  }
  /** What cannot be read on there is only looked at: a site can call a work a novel, or sell all of its chapters. */
  const goesAlong = ({ work }: MoveTarget): boolean => (series ? !!planMove(library, { from: url, to: work }) : known)
  const choose = (place: MoveTarget): void => { if (goesAlong(place)) setTarget(place); else open(place) }
  /** One that is only called alike was not opened yet. */
  const chooseAlike = async (source: SourceInfo, page: string): Promise<void> => {
    setOpening(page)
    const reply = await window.mangaShelf.sourceManga(source.id, page).catch(() => null)
    setOpening(null)
    if (reply?.ok && reply.value.chapters.length) choose({ source, work: reply.value })
    else navigate({ name: 'source-manga', sourceId: source.id, url: page })
  }
  return (
    // In a reader a press on the page turns it.
    <section className="other-sites" aria-label="Other sites with this series" data-testid="other-sites-list" onClick={(event) => event.stopPropagation()}>
      <p className="micro" role="status">
        {state === 'looking' ? 'Looking on your other sites…'
          : places.length ? `Also on ${places.length} ${places.length === 1 ? 'site' : 'sites'}${silent.length ? ` · No answer from ${silentNames(silent)}` : ''}`
          : nothingWords(silent, fit.length, alike.length > 0)}
      </p>
      {places.map(({ source, work, language, same, before }) => (
        <button key={work.url} type="button" className="other-site" data-testid="other-site" onClick={() => choose({ source, work })}>
          <strong><bdi>{shortName(source.name)}</bdi></strong>
          <span>{language === 'multi' ? LANGUAGE_NAME.multi : languageName(language)} &#183; {plural(work.chapters.length, 'chapter')}{chapter !== null && !same ? `, without chapter ${chapter}` : ''}{before ? ', you read it there before' : ''}</span>
          <span aria-hidden="true">&#8594;</span>
        </button>
      ))}
      {state === 'done' && !places.length && alike.map(({ source, item }) => (
        <button key={item.url} type="button" className="other-site" data-testid="other-alike" disabled={opening !== null} onClick={() => void chooseAlike(source, item.url)}>
          <strong><bdi>{shortName(source.name)}</bdi></strong>
          <span><bdi>{item.title}</bdi></span>
          <span aria-hidden="true">{opening === item.url ? '…' : '→'}</span>
        </button>
      ))}
      <MoveDialog from={url} target={target} wanted={wanted} onClose={() => setTarget(null)}
        look={target ? { label: sameIn(target.work) ? 'Only this chapter' : 'Look at its page', run: () => open(target) } : undefined} />
    </section>
  )
}
