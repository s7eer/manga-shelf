import { novelRefKey, splitNovelFile, type NovelRef } from '../../../shared/novel'
import type { Chapter, Series } from '../../../shared/types'
import { variantSourcePath } from '../../../shared/variants'
import { layOut, type Laid } from './laid'

/** The texts of the chapters around the one being read, asked for once and kept for a while. */

interface Known {
  laid: Laid | null
  asked: Promise<Laid>
}

const KEPT = 8
const texts = new Map<string, Known>()

/** Where a chapter's text comes from: its site, or a book file. */
export function novelRefOf(series: Pick<Series, 'rootPath' | 'web'>, chapter: Pick<Chapter, 'file' | 'absolutePath'>): NovelRef {
  if (series.web) return { from: 'site', sourceId: series.web.sourceId, url: chapter.file }
  const { name, id } = splitNovelFile(chapter.file) ?? { name: chapter.file, id: '1' }
  return { from: 'file', path: variantSourcePath(series.rootPath, name, chapter.absolutePath), id }
}

/** A chapter laid out, when it is here already. */
export const chapterHere = (ref: NovelRef): Laid | null => texts.get(novelRefKey(ref))?.laid ?? null

export function readChapter(ref: NovelRef, name: string): Promise<Laid> {
  const key = novelRefKey(ref)
  const known = texts.get(key)
  if (known) {
    texts.delete(key)
    texts.set(key, known)
    return known.asked
  }
  const entry: Known = {
    laid: null,
    asked: window.mangaShelf.readNovelChapter(ref).then((reply) => {
      if (!reply.ok) throw new Error(reply.message)
      if (!reply.value.blocks.length) throw new Error('There is no text in this chapter. It may be locked on its site.')
      return (entry.laid = layOut(reply.value, name))
    })
  }
  texts.set(key, entry)
  // What failed is asked for again the next time.
  entry.asked.catch(() => { if (texts.get(key) === entry) texts.delete(key) })
  for (const old of texts.keys()) {
    if (texts.size <= KEPT) break
    texts.delete(old)
  }
  return entry.asked
}

/** Leaving the reader: a chapter of a site may have been corrected when it is opened again. */
export const forgetTexts = (): void => texts.clear()
