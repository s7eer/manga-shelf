import { isBox, isGroupName, readNamesIn } from '../shared/chapter-groups'
import { sameTitle } from '../shared/chapter-list'
import { isWholeVolume, plainName, readChapterName, withoutBrackets } from '../shared/chapter-name'
import { isEditionName } from '../shared/editions'
import type { ChapterEntry } from '../shared/scan-rules'

/**
 * What the folders inside a folder are to it. "Volume 2" sorts the chapters of
 * the work around it, "Color" holds them once more, and "Naruto" beside
 * "Bleach" is a work of its own. The names say it, and the numbers of the
 * chapters: two works both begin at chapter 1, two parts of one do not.
 */
export interface InnerFolder {
  name: string
  /** Its chapters and books, their names with the folder in front ("Naruto\\Chapter 1.cbz"). */
  entries: ChapterEntry[]
  books: string[]
  unreadable: string[]
  /** Where the work begins when this folder is one: further in, when it holds nothing but one folder. */
  work: string
}

export interface SortedFolders {
  parts: InnerFolder[]
  editions: InnerFolder[]
  works: InnerFolder[]
}

/** What the names in a folder say. */
interface Said {
  /** Season and number of each chapter: "1|12"; "1|v3" for a whole volume. */
  numbers: Set<string>
  /** Titles of works: "One Piece" of "One Piece 1100.cbz", none of "Chapter 5.cbz". */
  titles: string[]
}

/** Names that only say what lies in the folder. */
const PLAIN = /^(?:(?:extra|special|bonus|side)?\s?(?:chapters?|episodes?|volumes?|stor(?:y|ies))|extras?|specials?|bonus|omakes?|(?:ال)?(?:فصول|حلقات|مجلدات)(?:\s(?:ال)?(?:إضافي|اضافي|خاص)[ةه])?|(?:ال)?(?:إضافات|اضافات))$/iu
const RANGE = /^\d+\s?[-–~]\s?\d+$/
const NUMBER = /^\d{1,4}$/

function saidBy(folders: Pick<InnerFolder, 'entries' | 'books'>[], name: string): Said {
  const numbers = new Set<string>()
  const titles = new Set<string>()
  const files = folders.flatMap(({ entries, books }) => [...entries, ...books.map((name): ChapterEntry => ({ name, kind: 'text' }))])
  for (const read of readNamesIn(name, files)) {
    const number = read.number ?? (isWholeVolume(read) ? `v${read.volume}` : null)
    if (number === null || read.special) continue
    numbers.add(`${read.season ?? 1}|${number}`)
    if (read.title) titles.add(read.title)
  }
  return { numbers, titles: [...titles] }
}

const shared = (a: Said, b: Said): number => [...a.numbers].filter((id) => b.numbers.has(id)).length
const overlap = (folders: Said[]): boolean => folders.some((folder, index) => folders.slice(index + 1).some((other) => shared(folder, other) > 0))
const sameLetters = (a: string, b: string): boolean => /\p{Script=Latin}/u.test(a) === /\p{Script=Latin}/u.test(b)

/** 1, 2, 3 in one folder and 4, 5, 6 in the next: one series, whatever the folders are called. One chapter in each proves nothing. */
function goOn(folders: Said[]): boolean {
  const titles = folders.flatMap((folder) => folder.titles)
  if (!folders.every((folder) => folder.numbers.size) || !titles.every((title) => sameTitle(title, titles[0]))) return false
  const ids = folders.flatMap((folder) => [...folder.numbers].map((id) => id.slice(id.indexOf('|') + 1)))
  const volumes = ids.filter((id) => id.startsWith('v')).length
  if (ids.length <= folders.length || (volumes && volumes < ids.length)) return false
  const all = ids.map((id) => Number(id.replace('v', ''))).sort((a, b) => a - b)
  return all.every((number, index) => index === 0 || (number > all[index - 1] && number - all[index - 1] <= 1))
}

/** The folders that only sort the chapters of the work called `around`: "Volume 2", "الموسم الثاني", "Chapters 1-50", "001-050", "Extras". */
function sortingFolders(inside: InnerFolder[], around: string): Set<InnerFolder> {
  const read = inside.map((folder) => ({ folder, words: withoutBrackets(plainName(folder.name)), ...readChapterName(folder.name, around) }))
  const named = read.filter(({ season, volume, said, words }) => season !== null || volume !== null || said || PLAIN.test(words) || RANGE.test(words))
  const untitled = named.filter(({ title, words }) => !title || PLAIN.test(words))
  // "Naruto v01" and "Naruto v02" are volumes of one work when nothing else lies beside them. Beside "Bleach" both are works.
  const titled = named.filter((folder) => !untitled.includes(folder))
  const sorting = titled.length > 1 && named.length === read.length && titled.every(({ title }) => sameTitle(title, titled[0].title)) ? named : untitled
  // A bare number can be a title ("86", "1984"). It sorts when it stands alone, or in a row of them.
  const numbered = read.filter(({ words }) => NUMBER.test(words)).sort((a, b) => Number(a.words) - Number(b.words))
  const inRow = numbered.every(({ words }, index) => Number(words) === (index ? Number(numbered[index - 1].words) + 1 : Math.min(1, Number(words))))
  if (numbered.length > 1 ? inRow || !overlap(numbered.map(({ folder }) => saidBy([folder], folder.name))) : read.length === sorting.length + 1) sorting.push(...numbered)
  return new Set(sorting.map(({ folder }) => folder))
}

/** So many chapters that are the very same ones are no chance: many works lie there with their first three. */
const A_COPY = 5

/**
 * Do the names in a folder speak of another work than the one around it? "One
 * Piece 1100.cbz" beside a folder "Naruto". A title in other letters can be the
 * same work in another language, and names such as "Chapter 5" say nothing.
 */
function isAnother(folder: InnerFolder, said: Said, own: Said, around: string): boolean {
  if (isEditionName(folder.name) || goOn([own, said])) return false
  if (said.titles.length) return said.titles.every((title) => ![around, ...own.titles].some((name) => sameTitle(name, title) || !sameLetters(name, title)))
  return own.titles.length > 0 && ![around, folder.name].some((name) => own.titles.some((title) => sameTitle(name, title)))
}

/**
 * Sorts the folders `inside` a folder called `name`, beside what lies at its
 * `top`. Each is compared with the chapters at the top and in the volumes, and
 * with the other folders, so that a single file beside many series does not make
 * one of them. `others` says that there are works further in already.
 */
export function sortFolders(top: Pick<InnerFolder, 'entries' | 'books'>, inside: InnerFolder[], name: string, others: boolean): SortedFolders {
  const around = withoutBrackets(plainName(name))
  const sorting = sortingFolders(inside, around)
  const sorted: SortedFolders = { parts: inside.filter((folder) => sorting.has(folder)), editions: [], works: [] }
  const own = saidBy([top, ...sorted.parts], name)
  const ofText = ![top, ...sorted.parts].some((folder) => folder.entries.length)
  const strangers = inside.filter((folder) => !sorting.has(folder)).map((folder) => ({ folder, said: saidBy([folder], folder.name) }))
  if (!own.numbers.size) {
    const oneSeries = strangers.length > 1 && !others && goOn(strangers.map(({ said }) => said))
    ;(oneSeries ? sorted.parts : sorted.works).push(...strangers.map(({ folder }) => folder))
    return sorted
  }
  const isVersion = ({ folder, said }: typeof strangers[number]): boolean => {
    if (isEditionName(folder.name)) return true
    if (said.numbers.size < own.numbers.size / 5) return false
    if (isGroupName(folder.name)) return true
    // "Naruto" is no version of the chapters that lie loose in "Downloads", and neither is one of two folders that both have chapter 1, unless it holds just what the work does.
    if (isBox(name)) return false
    const isCopy = said.numbers.size >= A_COPY && said.numbers.size === own.numbers.size && shared(said, own) === own.numbers.size
    return isCopy || !strangers.some((other) => other.folder !== folder && !isEditionName(other.folder.name) && !isGroupName(other.folder.name) && shared(said, other.said) > 0)
  }
  for (const { folder, said } of strangers) {
    // Four chapters beside eleven hundred, called "Episode A", are a story of their own; called "Color" they are what is done of an edition.
    const twice = shared(said, own)
    const isText = !folder.entries.length
    // Books and comics are never one work, and a second set of the same books is a translation: a work as well.
    if (isText !== ofText || (isText && twice) || isAnother(folder, said, own, around)) sorted.works.push(folder)
    else if (twice && twice >= said.numbers.size / 2 && isVersion({ folder, said })) sorted.editions.push(folder)
    else if (twice || strangers.some((other) => other.folder !== folder && shared(said, other.said))) sorted.works.push(folder)
    else sorted.parts.push(folder)
  }
  return sorted
}
