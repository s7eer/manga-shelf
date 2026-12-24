/** "Find on other sites": where else this work is, and the same chapter there. */
import { hasNovels, type SourceId } from '../../../shared/sources'
import { useNav } from '../state/nav'
import { useOtherSites } from '../state/all-sites'
import { useSourceList } from '../state/sources'

interface Props {
  sourceId: SourceId
  title: string
  /** The chapter to look for; null on a work's page. */
  chapter: number | null
  novel?: boolean
}

export function OtherSites({ sourceId, title, chapter, novel = false }: Props) {
  const { sources } = useSourceList()
  const { navigate, replace } = useNav()
  // A novel is looked for among novels, a manga among manga: they often have the same name.
  const fit = sources.filter((source) => (novel ? hasNovels(source) : !source.novels))
  const { places, state, look } = useOtherSites(fit, sourceId, title, chapter, novel)
  if (sources.length > 0 && !fit.some((source) => source.id !== sourceId && source.hasSearch)) return null
  if (state === 'idle') {
    return <button type="button" className="reader-control" data-testid="other-sites" onClick={() => void look()}>{chapter === null ? 'Find on other sites' : `Find chapter ${chapter} on another site`}</button>
  }
  return (
    <section className="other-sites" aria-label="Other sites with this work" data-testid="other-sites-list">
      <p className="micro" role="status">
        {state === 'looking' ? 'Looking on your other sites…' : places.length ? `Also on ${places.length} ${places.length === 1 ? 'site' : 'sites'}` : 'None of your other sites has it under this name.'}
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
          <span>{place.chapters.length} chapters{chapter !== null && !place.same ? `, without chapter ${chapter}` : ''}</span>
          <span aria-hidden="true">&#8594;</span>
        </button>
      ))}
    </section>
  )
}
