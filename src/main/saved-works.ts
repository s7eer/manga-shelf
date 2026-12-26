/**
 * A work of a site, put together from the notes in its downloaded chapters (saved-chapters.ts). On a new PC, or after going
 * back to an older copy, the library does not know it, and only its folders still say what they are.
 */
import { basename } from 'node:path'
import type { DownloadChapter } from '../shared/download-folders'
import type { SavedWork, SavedWorkChapter } from '../shared/sources'
import { readNote, type SavedChapters } from './saved-chapters'
import { siteNumber } from './source-downloads'
import { isPathInside } from './upscaler'

/** Notes read side by side: pages that are read must not wait behind hundreds of them. */
const AT_ONCE = 8

/** So many chapters of a folder are looked at to see whether the app saved them. */
const FIRST_NOTES = 3

/**
 * Chapters found in a folder, with the work on a site that they were saved from, wherever that folder was moved or copied to.
 * One more file for every chapter of a large library would slow each start, so the notes of a folder are read when its
 * first chapters have one.
 */
export async function withWorks(saved: SavedChapters, chapters: DownloadChapter[]): Promise<DownloadChapter[]> {
  const unknown = chapters.filter((chapter) => chapter.kind === 'images' && !saved.of(chapter.path))
  let noted = false
  for (const { path } of unknown.slice(0, FIRST_NOTES)) noted ||= !!(await saved.learn(path))
  return Promise.all(chapters.map(async (chapter) => {
    // A second copy of a chapter answers with the first one, and so does not become a work of its own.
    const from = chapter.kind !== 'images' ? null : saved.of(chapter.path) ?? (noted ? await saved.learn(chapter.path) : null)
    return from && !from.joined ? { ...chapter, saved: from } : chapter
  }))
}

/**
 * Did the app save this chapter here, so that its work has it? In the folder for downloads the note in it says so as well.
 * Anywhere else a note only tells that somebody saved it, perhaps on another PC. Then it is this library's only when it
 * `hasWork` from its site already.
 */
export async function isSavedHere(saved: SavedChapters, path: string, downloads: string | undefined, hasWork: (workUrl: string) => boolean): Promise<boolean> {
  if (saved.of(path)) return true
  const note = await readNote(path)
  if (!note || !((downloads && isPathInside(downloads, path)) || hasWork(saved.today(note.sourceId, note.workUrl)))) return false
  return !!(await saved.learn(path))
}

/** The chapters of it that are on disk, the newest first, as sites list them. Null when no note says what the work is called. */
export async function workFromNotes(saved: SavedChapters, workUrl: string): Promise<SavedWork | null> {
  const here = (await saved.list(workUrl)).flatMap(({ sourceId, chapterUrl, folder, joined }) => (folder && !joined ? [{ sourceId, chapterUrl, folder }] : []))
  const chapters: SavedWorkChapter[] = []
  let title = ''
  for (let at = 0; at < here.length; at += AT_ONCE) await Promise.all(here.slice(at, at + AT_ONCE).map(async ({ chapterUrl, folder }) => {
    const note = await readNote(folder)
    if (!note) return
    title ||= note.workTitle
    const inName = siteNumber(basename(folder), note.chapterTitle)
    const number = note.number === undefined ? inName.number : note.number
    chapters.push({ url: chapterUrl, title: note.chapterTitle, number, dateText: null, folder, place: inName.place })
  }))
  if (!title) return null
  return { sourceId: here[0].sourceId, url: workUrl, title, chapters: chapters.sort((a, b) => b.place - a.place) }
}
