/**
 * Auto-import takes a folder without asking, and it may have been pointed at Pictures or Documents by mistake: then the
 * family stood on the shelf, and the names of its folders were looked up online. So what comes in by itself has to look
 * like something to read. A folder that a person adds by hand is taken as it is. Only names are looked at.
 */
import { promises as fsp } from 'node:fs'
import { basename, join } from 'node:path'
import { FILE_ENDING } from '../shared/chapter-name'
import { workKey } from '../shared/download-folders'
import { bareTitle } from '../shared/online'
import { isPageName, readNames } from '../shared/scan-rules'
import type { ScannedChapter, ScanResult } from '../shared/types'
import { isPaper, namesChapter } from './download-scan'

/** Where Windows, phones and messengers put pictures. */
const PHOTO_FOLDER = /^(?:camera(?: roll)?|dcim|screenshots?|saved pictures|whatsapp.*|telegram.*|snapchat|instagram|facebook|messenger|wallpapers?|الكاميرا|لقطات(?: الشاشة)?|خلفيات)$/i
/** What they call one, whatever number stands behind it, or when it was taken. */
const PHOTO = /^(?:dsc[nf]?|pxl|mvimg|photo|screen ?shot|whatsapp|signal|telegram|fb_img|received|snap(?:chat)?|p\d{7}|صور[ةه]|لقطة)|(?:19|20)\d{6}[-_]\d{4,6}|(?:19|20)\d\d-\d\d-\d\d|-WA\d{4}/i
/** The same of a camera; but "img001.jpg" is a page as well. */
const FROM_CAMERA = /^(?:img|image|dcim)[-_ ]?\d/i
/** Photos and bills go by the year, the month or the day. */
const DATE = /^(?:cam ?scanner )?(?:(?:19|20)\d\d(?:[-_. ]\d\d?){0,2}|\d\d?[-_.]\d\d?[-_.](?:19|20)\d\d)(?:[-_. ][-_.:\d ]*)?$/i
/** What lies in the documents of everybody, and is no title: "CV.pdf", "Contract 2.pdf". */
const EVERYDAY = new RegExp(`^(?:my )?(?:${[
  'cv|resume|contracts?|statements?|letters?|passports?|visas?|tickets?|bookings?|certificates?|insurance|tax(?:es)?|bills?|bank|salary|payslips?|forms?|documents?|scan(?:s|ned)?|cam ?scanner',
  '(?:ال)?(?:سير[ةه]|سير[ةه] (?:ال)?ذاتي[ةه]|عقد|عقود|خطابات|جواز(?: سفر)?|تأشير[ةه]|تذكر[ةه]|تذاكر|حجز|شهاد[ةه]|شهادات|تأمين|راتب|كشف(?: حساب)?|هوي[ةه]|[إا]قام[ةه]|نموذج|مستندات)'
].join('|')})$`, 'iu')
/** Only comics and books come in these. */
const FOR_READING = /\.(?:cb[zr7t]|epub)$/i
/** Of so many chapters the pictures are looked at. */
const LOOK_AT = 3

const stemOf = (name: string): string => name.replace(/\.\w+$/, '')
/** Are these numbers counted through? A few may be missing. */
const isRun = (numbers: readonly number[], count: number): boolean =>
  new Set(numbers).size >= count * 0.6 && Math.max(...numbers) - Math.min(...numbers) <= count * 2 + 5

/** Pictures that are pages, counted from the first one: "001.jpg", "One Piece - 1044 - 01.png", "img0001.jpg", and not "IMG_4711.jpg". */
export function arePages(names: readonly string[]): boolean {
  // Behind a page can stand what proves that it is whole: "p01 [1A2B3C4D].png".
  const stems = names.map(stemOf).filter((stem) => !PHOTO.test(stem)).map((stem) => stem.replace(/\s*[[(][\da-f]{8}[\])]$/i, ''))
  const numbers = (which: RegExp): number[] => stems.flatMap((stem) => { const found = which.exec(stem); return found ? [Number(found[1])] : [] })
  // "012-013.jpg" is a double page, "12_1.jpg" the first page of chapter 12, and "x1-9a8b7c6d.png" the first one of all.
  return [numbers(/(\d{1,5})(?:[-_]\d{1,4})?\D*$/), numbers(/(\d{1,5})\D*$/), numbers(/^[a-z]?(\d{1,4})-/i)]
    .some((found) => found.length > 1 && Math.min(...found) <= 2 && isRun(found, names.length))
}

/** Do both begin with the same name, as "One Piece 1.pdf" in "One Piece (Digital)"? Whoever makes a folder for a manga calls both like it. */
function isCalledLike(folder: string, words: string): boolean {
  const title = bareTitle(folder)
  const [one, other] = [title, words].map((name) => name.split(/[^\p{L}\p{M}]+/u).map(workKey).filter(Boolean))
  if (!one.length || !other.length || one.join('').length < 2) return false
  const differs = one.findIndex((word, index) => word !== other[index])
  // "slamdunk001.pdf" in "Slam Dunk", and "Vinland Saga Book One.pdf" in "Vinland Saga Deluxe".
  return workKey(words).startsWith(workKey(title)) || differs > 1 || differs === other.length
}

/** Does nothing in this folder say that it is of another work? "Naruto 1.cbz" and "Bleach 1.cbz" in "Shonen" do. */
export const isOneByName = ({ folderName, chapters, loose }: ScanResult): boolean =>
  !loose && readNames(chapters.map(({ file }) => ({ name: basename(file), kind: 'pdf' }))).every(({ title }) => !title || isCalledLike(folderName, title))

/** Files that are chapters: made for comics or books, saying so, counted through, or called like their folder. A PDF or ZIP can be anything. */
function areChapters(folder: string, files: readonly string[]): boolean {
  if (files.some((file) => FOR_READING.test(file))) return true
  const read = readNames(files.map((name) => ({ name, kind: 'pdf' })))
  if (isPaper(folder) || EVERYDAY.test(folder.trim()) || read.some(({ title }) => isPaper(title))) return false
  const found = files.flatMap((file, index) => {
    const stem = file.replace(FILE_ENDING, ''), words = stem.replace(/[\p{N}\p{P}\s]+/gu, ' ').trim()
    return DATE.test(stem) || PHOTO.test(stem) || EVERYDAY.test(words) ? [] : [{ file, words, number: read[index].number }]
  })
  if (found.some(({ file, words }) => namesChapter(file, 'pdf') || isCalledLike(folder, words))) return true
  const numbers = found.flatMap(({ number }) => number ?? [])
  return numbers.length > 2 && isRun(numbers, files.length)
}

/** The folder of a chapter that is made of pictures. */
export const folderOf = ({ rootPath }: Pick<ScanResult, 'rootPath'>, { absolutePath, file }: Pick<ScannedChapter, 'absolutePath' | 'file'>): string => absolutePath ?? join(rootPath, file)
const picturesOf = async (scan: ScanResult, chapter: ScannedChapter): Promise<string[]> =>
  (await fsp.readdir(folderOf(scan, chapter)).catch(() => [] as string[])).filter(isPageName)

export async function isSomethingToRead(scan: ScanResult): Promise<boolean> {
  if (scan.suggestedKind === 'novel') return !isPaper(scan.folderName)
  const files = scan.chapters.filter(({ kind }) => kind !== 'images').map(({ file }) => basename(file))
  if (files.length && areChapters(scan.folderName, files)) return true
  const pictures = scan.chapters.filter(({ kind }) => kind === 'images')
  if (!pictures.length || PHOTO_FOLDER.test(scan.folderName.trim())) return false
  const some = pictures.filter((_, index) => index < LOOK_AT - 1 || index === pictures.length - 1)
  const seen = await Promise.all(some.map((chapter) => picturesOf(scan, chapter)))
  if (seen.some(arePages)) return true
  // Pages without a number of their own, in folders that say which chapter they are.
  const photos = seen.flat().filter((name) => PHOTO.test(name) || FROM_CAMERA.test(name)).length
  return photos < seen.flat().length / 2 && pictures.some(({ absolutePath, file }) => absolutePath !== scan.rootPath && !DATE.test(basename(file)) && namesChapter(basename(file), 'images'))
}
