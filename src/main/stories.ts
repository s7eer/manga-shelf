/**
 * Which titles are one story: its manga and its novel, the same work in a folder and on a site, or on two sites that
 * call it by other names. The names book asks (work-names.ts), so that a character has one name in all of them.
 */
import { nameKey } from '../shared/title-key'
import type { Library, Series } from '../shared/types'

/** A word that stands for more works than this is no name of any of them ("details", out of their addresses). */
const MOST_ALIKE = 5

/** Without AniList's synonyms: "Road" can stand among those of three works. */
const namesOf = ({ title, aliases = [], anilist, downloadSource, web }: Series): string[] =>
  [title, ...aliases, web?.title, downloadSource?.name, anilist?.title, anilist?.english, anilist?.romaji, anilist?.native].filter((name): name is string => !!name && !!nameKey(name))

export class Stories {
  private series: readonly Series[] = []
  /** By the key of a name: every title of its story. Made when somebody asks. */
  private titles: Map<string, string[]> | null = null

  /** The library as it is now. */
  note({ series }: Pick<Library, 'series'>): void {
    this.series = series
    this.titles = null
  }

  /** The title itself, and every other one of its story. */
  titlesOf(work: string): string[] {
    const key = nameKey(work)
    return [work, ...((this.titles ??= this.gather()).get(key) ?? []).filter((title) => nameKey(title) !== key)]
  }

  private gather(): Map<string, string[]> {
    const works = new Map<string, Set<Series>>()
    for (const series of this.series) for (const name of namesOf(series)) works.set(nameKey(name), (works.get(nameKey(name)) ?? new Set()).add(series))
    const titles = new Map<string, string[]>()
    const told = new Set<Series>()
    for (const first of this.series) {
      if (told.has(first)) continue
      const story = new Map<string, string>()
      for (const queue = [first]; queue.length;) {
        const series = queue.pop()!
        if (told.has(series)) continue
        told.add(series)
        for (const name of namesOf(series)) {
          story.set(nameKey(name), story.get(nameKey(name)) ?? name)
          const alike = works.get(nameKey(name))!
          if (alike.size <= MOST_ALIKE) queue.push(...alike)
        }
      }
      for (const key of story.keys()) if (!titles.has(key)) titles.set(key, [...story.values()])
    }
    return titles
  }
}
