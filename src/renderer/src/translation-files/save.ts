/** Puts the translations of some chapters of a work into one file for somebody else. */
import type { SaveTranslations } from '../../../shared/translation-file'
import { nameFromUrl } from '../../../shared/web-series'
import type { Work } from './compare'
import { shapesOnDisk, shapesOnSite } from './shapes'
import type { Translated } from './wishes'
import { nameForOthers } from './words'
import { openHere } from './work'

/** The shapes of its pages: with them it fits the files of somebody who does not read on this site. Pictures are only fetched for the chapter that is being read. */
async function shapesOf({ web }: Work, { chapter: { file }, key }: Translated): Promise<number[]> {
  if (key.kind === 'text') return []
  if (!web) return shapesOnDisk(key.sourceUrl).catch(() => [])
  const open = openHere()
  const isOpen = open?.chapter.file === file
  // The site is not asked for the others: a file of a hundred chapters would be a hundred requests.
  const images = isOpen ? open.images : await window.mangaShelf.pagesHere(web.sourceId, file).catch(() => null)
  return images?.length === key.pageCount ? shapesOnSite(images!, isOpen) : []
}

/** Answers with the name of the file; null when somebody changed their mind. `onStep` answers whether somebody still waits for it. */
export async function saveTranslations(work: Work, translated: readonly Translated[], onStep?: (done: number) => boolean): Promise<string | null> {
  const wanted: SaveTranslations['chapters'] = []
  for (const { chapter, key } of translated) {
    if (onStep?.(wanted.length) === false) return null
    wanted.push({
      key, number: Number.isFinite(chapter.number) ? chapter.number : null, name: nameForOthers(work, chapter),
      ...(work.web ? { url: chapter.file } : {}), shapes: await shapesOf(work, { chapter, key })
    })
  }
  if (onStep?.(wanted.length) === false) return null
  const { title, web, anilist } = work
  const language = translated[0]?.key.language ?? 'ar'
  const also = [...new Set([anilist?.title, anilist?.english, anilist?.romaji, anilist?.native, web && nameFromUrl(web.url)])].filter((name): name is string => !!name && name !== title)
  return window.mangaShelf.saveTranslationFile({
    language, work: title, title, also, ...(anilist ? { anilist: anilist.id } : {}), ...(web ? { site: { id: web.sourceId, url: web.url } } : {}), chapters: wanted
  })
}
