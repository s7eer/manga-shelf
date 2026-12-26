/** What data says to a library that asks for a work: its names in every language, which chapters are in which volume, and covers of the volumes. */
import type { SiteVolumes } from '../../shared/sites'
import { chapterNumber, mergeVolumes, MOST_NAMES, volumeNumber, type NamedWork, type VolumeChapters, type VolumeCover } from '../../shared/volume-lists'
import { bestList, isObject, within, workAddress, type DataReader } from './data-answers'
import { byLanguage, take, wordsAt, wordsOf } from './data-path'

const LONGEST_NAME = 200
/** What its list of covers calls things, where the recipe does not say. */
const USUAL = { volume: 'volume|vol|volume_number|volumeNumber|number', language: 'language|lang|locale', file: 'file|fileName|file_name|cover|image|url' }

const numberIn = (words: string | undefined, least: number, most: number): number | null => { const number = /^\d{1,10}$/.test(words ?? '') ? Number(words) : 0; return number >= least && number <= most ? number : null }

/** The works of an answer with all that tells one from others of its name. */
export function namedWorksIn(data: unknown, reader: DataReader): NamedWork[] {
  const { names } = reader
  return bestList(data, (work): NamedWork | null => {
    const url = isObject(work) ? workAddress(work, reader) : null
    const [title, language, aniList, year] = [names.title, names.kind, names.aniList, names.year].map((path) => (path && isObject(work) ? wordsAt(work, path)[0] : undefined))
    if (!url || !title) return null
    const said = take(work, names.names).flat().flatMap((value): [string, string][] => Object.entries(byLanguage(value) ?? { '': wordsOf(value) || (wordsAt(value, 'title|name')[0] ?? '') }))
    const english = said.find(([spoken]) => spoken === 'en')?.[1].trim()
    const all = [title, ...said.map(([, name]) => name.trim())].filter((name, index, every) => name && every.indexOf(name) === index)
    return {
      url, title: title.slice(0, LONGEST_NAME), names: all.map((name) => name.slice(0, LONGEST_NAME)).slice(0, MOST_NAMES), ...(english && english !== title ? { english: english.slice(0, LONGEST_NAME) } : {}),
      aniList: numberIn(aniList, 1, 9_999_999_999), year: numberIn(year, 1801, 2999), ...(/^[a-z]{2}(?:-[a-z]{2})?$/.test(language ?? '') ? { language } : {})
    }
  })
}

/** What a list or an object holds, each with the name it stands under; in a list that is none. */
const entriesOf = (value: unknown): [string, unknown][] => (Array.isArray(value) ? value.map((entry): [string, unknown] => ['', entry]) : isObject(value) ? Object.entries(value) : [])

/** A number that stands in the entry, or that it stands under. */
const numberOf = ([name, entry]: [string, unknown], path: string, read: (words: unknown) => number | null): number | null => read(isObject(entry) ? wordsAt(entry, path)[0] : wordsOf(entry)) ?? read(name)

/** Volumes with the numbers of their chapters, wherever the data has them: `{ "volumes": { "1": { "chapters": { "1": …, "2": … } } } }`, or as lists. */
export function volumesIn(data: unknown): VolumeChapters[] {
  let best: VolumeChapters[] = []
  for (const value of within(data)) {
    const found = entriesOf(value).flatMap((entry): VolumeChapters[] => {
      const volume = isObject(entry[1]) ? numberOf(entry, 'volume|vol|volume_number|volumeNumber|number', volumeNumber) : null
      const inside = isObject(entry[1]) ? entry[1].chapters : undefined
      if (volume === null || !Number.isInteger(volume) || inside === undefined) return []
      return [{ volume, chapters: entriesOf(inside).flatMap((chapter) => numberOf(chapter, 'chapter|number|chapter_number|chapterNumber', chapterNumber) ?? []) }]
    })
    if (found.length > best.length) best = found
  }
  return mergeVolumes([best])
}

/** The covers of a list. `lies`: the address of a cover, by what the list says of it. */
export function coversIn(data: unknown, { volume, language, file }: SiteVolumes, lies: (said: (name: string) => string | null) => Pick<VolumeCover, 'url' | 'small'> | null): VolumeCover[] {
  return bestList(data, (entry): VolumeCover | null => {
    if (!isObject(entry)) return null
    const [number, spoken, name] = [volume ?? USUAL.volume, language ?? USUAL.language, file ?? USUAL.file].map((path) => wordsAt(entry, path)[0])
    const of = volumeNumber(number)
    const at = of !== null && name ? lies((asked) => (asked === 'file' ? name : wordsAt(entry, asked)[0] ?? null)) : null
    return at && of !== null ? { volume: of, language: spoken?.toLowerCase().slice(0, 20) || 'unknown', ...at } : null
  })
}
