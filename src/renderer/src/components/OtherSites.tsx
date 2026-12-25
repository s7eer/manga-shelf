/** "Find on other sites": where else this work is, and the same chapter there. */
import { languageName } from '../../../shared/languages'
import { hasNovels, type SourceId, type SourceInfo } from '../../../shared/sources'
import { LANGUAGE_NAME, shortName } from '../sites/names'
import { useNav } from '../state/nav'
import { useOtherSites } from '../state/all-sites'
import { useSourceList } from '../state/sources'

interface Props {
  sourceId: SourceId
  title: string
  /** What else the work is called. */
  names?: readonly string[]
  /** The chapter to look for; null on a work's page. */
  chapter: number | null
  novel?: boolean
  /** Beside small buttons. */
  small?: boolean
}

/** Where nothing was found: a site that did not answer has not said no. */
function nothingWords(silent: SourceInfo[], asked: number): string {
  if (silent.length === asked) return 'Your other sites did not answer.'
  return `None of your other sites has it.${silent.length ? ` No answer from ${silent.map((source) => shortName(source.name)).join(', ')}.` : ''}`
}

const NO_NAMES: readonly string[] = []

export function OtherSites({ sourceId, title, names = NO_NAMES, chapter, novel = false, small = false }: Props) {
  const { sources } = useSourceList()
  const { navigate, replace } = useNav()
  // A novel is looked for among novels, a manga among manga: they often have the same name.
  const fit = sources.filter((source) => (novel ? hasNovels(source) : !source.novels))
  const others = fit.filter((source) => source.id !== sourceId && source.hasSearch)
  const language = sources.find((source) => source.id === sourceId)?.language
  const { places, silent, state, look } = useOtherSites(fit, sourceId, { title, names, chapter, language, novel })
  if (sources.length > 0 && !others.length) return null
  if (state === 'idle') {
    return <button type="button" className={`reader-control${small ? ' small' : ''}`} data-testid="other-sites" onClick={look}>{chapter === null ? 'Find on other sites' : `Find chapter ${chapter} on another site`}</button>
  }
  return (
    <section className="other-sites" aria-label="Other sites with this work" data-testid="other-sites-list">
      <p className="micro" role="status">
        {state === 'looking' ? 'Looking on your other sites…' : places.length ? `Also on ${places.length} ${places.length === 1 ? 'site' : 'sites'}` : nothingWords(silent, others.length)}
      </p>
      {places.map((place) => (
        <button
          key={place.source.id} type="button" className="other-site"
          onClick={() => {
            if (place.same) replace({ name: 'source-reader', sourceId: place.source.id, mangaUrl: place.url, chapterUrl: place.same.url, page: 1 })
            else navigate({ name: 'source-manga', sourceId: place.source.id, url: place.url })
          }}
        >
          <strong><bdi>{place.source.name.split(' — ')[0]}</bdi></strong>
          <span>{place.language === 'multi' ? LANGUAGE_NAME.multi : languageName(place.language)} &#183; {place.chapters.length} chapters{chapter !== null && !place.same ? `, without chapter ${chapter}` : ''}</span>
          <span aria-hidden="true">&#8594;</span>
        </button>
      ))}
    </section>
  )
}
