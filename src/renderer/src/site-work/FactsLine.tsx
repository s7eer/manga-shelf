/** Who made a work, since when, and where it is read: one quiet line under its story. */
import type { SourceMangaDetails } from '../../../shared/sources'
import { spokenLanguage } from './page-words'
import { peopleOf, timesOf, type MadeBy } from './story'

export function FactsLine({ work, made, novel, site, language }: { work: SourceMangaDetails | null; made: MadeBy; novel: boolean; site: string; language: string }) {
  const people = peopleOf(work ?? { author: null, artist: null }, made.people), { year, state } = timesOf(work?.status ?? 'unknown', made)
  const kind = novel && <span data-testid="source-kind">A novel</span>
  return (
    <p className="site-work-facts">
      {people.length > 0
        ? <>{kind}{kind && ' by '}{people.map((person, i) => <span key={person}>{i > 0 && (i === people.length - 1 ? ' and ' : ', ')}<bdi>{person}</bdi></span>)}{year && `, ${year}`}. </>
        : <>{kind}{kind && '. '}{year && `${year.charAt(0).toUpperCase()}${year.slice(1)}. `}</>}
      {state && `${state}. `}
      <span data-testid="source-language">On <bdi>{site}</bdi>{language !== 'multi' && ` in ${spokenLanguage(language)}`}</span>
    </p>
  )
}
