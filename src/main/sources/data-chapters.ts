/** The chapters of a work in data, and the pages or the text of one. */
import type { SourceChapterPages } from '../../shared/sources'
import { address } from './addresses'
import { isRealImageUrl, statedSize } from './base'
import { bestList, firstObject, isObject, ownAddress, picture, type DataReader, type Json } from './data-answers'
import type { DataName } from '../../shared/sites'
import { take, wordsAt, wordsOf } from './data-path'
import { inOneLanguage, type Upload } from './one-language'

const FEWEST_PAGES = 3
const LONGEST_NAME = 200

/** "Chapter 70 - Its name", or "Volume 2 - Chapter 70" when it has none. Many names are the number once more. */
function titleOf(number: number | null, name: string, volume: string): string {
  if (number === null) return name || (volume ? `Volume ${volume}` : 'Oneshot')
  const isNumber = name.replace(/^(?:chapter|ch\.?|episode|ep\.?|الفصل|فصل)\s*/i, '') === String(number)
  return name && !isNumber ? `Chapter ${number} - ${name}` : volume ? `Volume ${volume} - Chapter ${number}` : `Chapter ${number}`
}

/** Sold, or only for some: a mark that says so, or a price. */
const isSold = (chapter: Json, { names }: DataReader): boolean => take(chapter, names.locked).some((said) => said === true || Number(said) > 0)

/** What stands under a name, by the app's word for it or by the site's own. */
export const saidIn = (entry: unknown, { names }: DataReader) => (name: string): string | null => wordsAt(entry, Object.hasOwn(names, name) && names[name as DataName] ? names[name as DataName] : name)[0] ?? null

/** The day behind a number: seconds or milliseconds. Null for one that can be none. */
function dayOf(time: number): string | null {
  const at = new Date(time < 1e11 ? time * 1000 : time), year = at.getUTCFullYear()
  return year > 1970 && year < 2200 ? at.toISOString() : null
}

/** The chapters of the work at `workUrl`, in the order of the data. `at`: how the address of each is made (SiteChapters.chapter). */
export function uploadsInData(data: unknown, reader: DataReader, workUrl: string, at?: string): Upload[] {
  const { names, home } = reader
  return bestList(data, (chapter): Upload | null => {
    if (!isObject(chapter) || wordsAt(chapter, names.elsewhere).length) return null
    const [said, name = '', volume = '', language, team] = [names.number, names.name, names.volume, names.language, names.team].map((path) => wordsAt(chapter, path)[0])
    const number = said !== undefined && Number.isFinite(Number(said.replace(',', '.'))) ? Number(said.replace(',', '.')) : null
    const slug = wordsAt(chapter, 'slug')[0]
    const url = at ? address(at, home, { url: workUrl, said: saidIn(chapter, reader) }) : ownAddress(chapter, reader)?.href ?? (slug ? `${workUrl.replace(/\/$/, '')}/${encodeURI(slug)}` : null)
    const [time] = take(chapter, names.at)
    // A number alone is anything: a person, a team. One without a name says at least when it came.
    if (!url || url === workUrl || (number === null && !name && !volume && !(at && time !== undefined))) return null
    return {
      language: language ?? null, team: team ?? null,
      chapter: { url, title: titleOf(number, name.slice(0, LONGEST_NAME), volume.slice(0, LONGEST_NAME)), number, dateText: typeof time === 'number' ? dayOf(time) : wordsOf(time) || null, ...(language ? { language } : {}), ...(isSold(chapter, reader) ? { locked: true as const } : {}) }
    }
  })
}

export const chaptersInData = (data: unknown, reader: DataReader, workUrl: string, at?: string): ReturnType<typeof inOneLanguage> => inOneLanguage(uploadsInData(data, reader, workUrl, at))

/** The pages of a chapter. `pageAt`: what the address of each is made of, where the data only names the files. Null when it has none. */
export function pagesInData(data: unknown, reader: DataReader, pageAt?: string): Pick<SourceChapterPages, 'images' | 'sizes'> | null {
  const read = (entry: unknown, index: number): { url: string; order: number; size: ReturnType<typeof statedSize> } | null => {
    const file = isObject(entry) ? wordsAt(entry, 'url|src|image|image_url|imageUrl|path|file|link')[0] : wordsOf(entry)
    const url = !file ? null : pageAt ? pageAt.replace(/\{@([^{}]*)\}/g, (_, name: string) => (name === 'file' ? file : saidIn(data, reader)(name) ?? '')) : /\.(?:jpe?g|png|webp|avif|gif)(?:$|\?)/i.test(file) || isObject(entry) ? picture(file, reader.home) : null
    if (!url || !isRealImageUrl(url)) return null
    const [order, width, height] = isObject(entry) ? ['order|index|page|number', 'width', 'height'].map((path) => wordsAt(entry, path)[0]) : []
    return { url, order: order !== undefined && Number.isFinite(Number(order)) ? Number(order) : index, size: statedSize(width, height) }
  }
  const inOrder = (entries: unknown[]): { url: string; order: number; size: ReturnType<typeof statedSize> }[] => entries.flatMap((entry, index) => read(entry, index) ?? []).sort((a, b) => a.order - b.order)
  let pages = firstObject(data, (box) => { const found = inOrder(take(box, reader.names.images).flat()); return found.length ? found : null }) ?? []
  if (!pages.length && !pageAt) {
    let index = 0
    // Under a name nobody thought of: the longest list of pictures there is.
    const found = bestList(data, (entry) => read(entry, index++))
    pages = found.length >= FEWEST_PAGES ? found : []
  }
  const once = pages.filter((page, at) => pages.findIndex((other) => other.url === page.url) === at)
  return once.length ? { images: once.map(({ url }) => url), sizes: once.map(({ size }) => size) } : null
}

/** The text of a chapter as the data has it: one piece of HTML, or many in their order. Null when there is none. */
export function textInData(data: unknown, { names }: DataReader): string | null {
  const boxes = [data, ...(isObject(data) ? Object.values(data) : [])].filter(isObject)
  for (const box of boxes) {
    const pieces = take(box, names.text).flat(4).filter((piece): piece is string => typeof piece === 'string')
    if (pieces.length) return pieces.join('\n')
  }
  return null
}
