/** How the chapters that are here are looked at when a file is compared with them (compare.ts). */
import { novelRefOf } from '../../../shared/novel'
import { friendlyMessage } from '../pdf/sources'
import { numbered } from '../novel/translated-text'
import { layOut } from '../novel/laid'
import { keyOf, type Look } from './compare'
import { shapesOnDisk, shapesOnSite } from './shapes'
import { openHere } from './work'

export const look: Look = {
  pages: async (work, chapter, variant) => {
    if (work.web) {
      const open = openHere()
      if (!open?.images || open.chapter.file !== chapter.file) return null
      return { count: open.images.length, shapes: await shapesOnSite(open.images, true) }
    }
    const key = keyOf(work, chapter, variant)
    const shapes = key.kind === 'pages' ? await shapesOnDisk(key.sourceUrl) : []
    return { count: shapes.length, shapes }
  },
  texts: async (work, chapter) => {
    const open = openHere()
    if (open?.texts && open.work.id === work.id && open.chapter.key === chapter.key) return open.texts
    if (work.web) return null
    const reply = await window.mangaShelf.readNovelChapter(novelRefOf(work, chapter))
    if (!reply.ok) throw new Error(friendlyMessage(reply.message))
    return numbered(layOut(reply.value, chapter.label))
  }
}
