import { novelRefKey, type NovelRef } from '../../../shared/novel'
import { layOut, type Laid } from './laid'

/** The texts of the chapters around the one being read, asked for once and kept for a while. */

interface Known {
  laid: Laid | null
  asked: Promise<Laid>
}

const KEPT = 8
const texts = new Map<string, Known>()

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
