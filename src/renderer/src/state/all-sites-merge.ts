/** Merging the answers of several sites into one list of works. Pure functions, no React. */
import type { SourceId, SourceMangaSummary } from '../../../shared/sources'
import { nameKey } from '../../../shared/title-key'

export interface FoundWork {
  key: string
  title: string
  thumbnail: string | null
  novel: boolean
  /** Where it was found, in the order the sites are listed. */
  places: SourceMangaSummary[]
}

export type SiteAnswer = { items: SourceMangaSummary[] } | { failed: true }

/** 3 = the very name, 2 = starts with it, 1 = every word is in it, 0 = the site thought of something else. */
export function relevance(title: string, query: string): number {
  const key = nameKey(title)
  const wanted = nameKey(query)
  if (key === wanted) return 3
  if (wanted && key.startsWith(wanted)) return 2
  return query.split(/\s+/).map(nameKey).filter(Boolean).every((word) => key.includes(word)) ? 1 : 0
}

/** Merge the sites' answers: best match first, then the works found on more sites. */
export function mergeResults(query: string, order: SourceId[], answers: Partial<Record<SourceId, SiteAnswer>>): FoundWork[] {
  const works = new Map<string, FoundWork & { rank: number; at: number }>()
  for (const id of order) {
    const answer = answers[id]
    if (!answer || 'failed' in answer) continue
    answer.items.forEach((item, index) => {
      // The novel and the manga of one name are two works.
      const key = `${nameKey(item.title) || item.url}${item.kind === 'novel' ? ' novel' : ''}`
      const work = works.get(key)
      if (!work) works.set(key, { key, title: item.title, thumbnail: item.thumbnail, novel: item.kind === 'novel', places: [item], rank: relevance(item.title, query), at: index })
      else if (!work.places.some((place) => place.sourceId === item.sourceId)) {
        work.places.push(item)
        work.thumbnail ??= item.thumbnail
        work.at = Math.min(work.at, index)
      }
    })
  }
  const all = [...works.values()]
  // Some sites answer anything with their newest works: drop those once real matches exist.
  const real = all.some((work) => work.rank > 0) ? all.filter((work) => work.rank > 0) : all
  return real.sort((a, b) => b.rank - a.rank || b.places.length - a.places.length || a.at - b.at)
    .map(({ rank: _rank, at: _at, ...work }) => work)
}
