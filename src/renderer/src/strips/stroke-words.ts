/** What a ruler says of a place one points at: a chapter by its name, or all chapters of a stroke. Pure, no React. */
import type { RulerChapter, RulerVolume } from './chapter-ruler'

const large = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
const isNumbered = ({ name }: RulerChapter): boolean => /^\d/.test(name)
/** An extra has no number and says what it is. */
const ownOf = (chapter: RulerChapter): string => chapter.label ?? (isNumbered(chapter) ? `chapter ${chapter.name}` : chapter.name)
const inBook = (volumes: readonly RulerVolume[] | undefined, index: number): RulerVolume | undefined => volumes?.find(({ from, to, isPart }) => !isPart && index >= from && index <= to)
const ends = (from: string, to: string, isNext: boolean): string => `${from} ${isNext ? 'and' : 'to'} ${to}`

/** "Volume 4, chapter 31", "Chapter 13 is not here". */
export function chapterWords(chapters: readonly RulerChapter[], index: number, volumes?: readonly RulerVolume[]): string {
  const own = ownOf(chapters[index]), volume = own.startsWith('Volume') ? undefined : inBook(volumes, index)
  return `${volume ? `${/^\d/.test(volume.name) ? `Volume ${volume.name}` : volume.name}, ${own}` : large(own)}${chapters[index].here ? '' : ' is not here'}`
}

/** "Chapters 541 to 545", "Volumes 4 and 5, chapters 38 to 42", "Chapters 81 to 85, 84 is not here". */
export function strokeWords(chapters: readonly RulerChapter[], from: number, to: number, volumes?: readonly RulerVolume[]): string {
  if (to - from < 2) return chapterWords(chapters, from, volumes)
  const all = chapters.slice(from, to), numbered = all.filter(isNumbered), missing = all.filter(({ here }) => !here), areBooks = numbered.some(({ label }) => label?.startsWith('Volume'))
  const names = numbered.length > 1 ? `${areBooks ? 'volumes' : 'chapters'} ${ends(numbered[0].name, numbered.at(-1)!.name, numbered.length === 2)}` : ends(ownOf(all[0]), ownOf(all.at(-1)!), all.length === 2)
  const [first, last] = areBooks ? [] : [inBook(volumes, from), inBook(volumes, to - 1)]
  const books = !first || !last || ![first, last].every(({ name }) => /^\d/.test(name)) ? '' : first === last ? `volume ${first.name}, ` : `volumes ${ends(first.name, last.name, volumes!.indexOf(last) - volumes!.indexOf(first) === 1)}, `
  const lacks = !missing.length ? '' : missing.length === all.length ? ' are not here' : missing.length === 1 ? `, ${missing[0].name} is not here` : `, ${missing.length} of them are not here`
  return `${large(books + names)}${lacks}`
}
