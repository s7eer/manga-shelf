/**
 * A work of a site, put together from the notes in its downloaded chapters (saved-chapters.ts). On a new PC, or after going
 * back to an older copy, the library does not know it, and only its folders still say what they are.
 */
import { basename } from 'node:path'
import type { SavedWork, SourceChapter } from '../shared/sources'
import { readNote, type SavedChapters } from './saved-chapters'
import { siteNumber } from './source-downloads'

/** Notes read side by side: pages that are read must not wait behind hundreds of them. */
const AT_ONCE = 8

/** The chapters of it that are on disk, the newest first, as sites list them. Null when no note says what the work is called. */
export async function workFromNotes(saved: SavedChapters, workUrl: string): Promise<SavedWork | null> {
  const here = (await saved.list(workUrl)).flatMap(({ sourceId, chapterUrl, folder, joined }) => (folder && !joined ? [{ sourceId, chapterUrl, folder }] : []))
  const chapters: { chapter: SourceChapter; place: number }[] = []
  let title = ''
  for (let at = 0; at < here.length; at += AT_ONCE) await Promise.all(here.slice(at, at + AT_ONCE).map(async ({ chapterUrl, folder }) => {
    const note = await readNote(folder)
    if (!note) return
    title ||= note.workTitle
    const inName = siteNumber(basename(folder), note.chapterTitle)
    const number = note.number === undefined ? inName.number : note.number
    chapters.push({ chapter: { url: chapterUrl, title: note.chapterTitle, number, dateText: null }, place: inName.place })
  }))
  if (!title) return null
  return { sourceId: here[0].sourceId, url: workUrl, title, chapters: chapters.sort((a, b) => b.place - a.place).map(({ chapter }) => chapter) }
}
