/**
 * Some works count in their own way: "# 110", "Mission 146", "Hello,Abyss 74". Taken
 * for specials without a number, their list ran backwards and "Start reading"
 * opened the end of the story. When no chapter of a list has a number and nearly
 * all names are one word with a number, that number is the chapter's.
 */
import type { SourceChapter } from '../../shared/sources'

const COUNTED = /^\s*([\p{L}][\p{L}\s.,'’-]{0,24}?|)\s*#?\s*(\d{1,4}(?:\.\d{1,2})?)\s*$/u

export function withCountedNames(chapters: SourceChapter[]): SourceChapter[] {
  if (chapters.length < 2 || chapters.some((chapter) => chapter.number !== null)) return chapters
  const read = chapters.map((chapter) => COUNTED.exec(chapter.title))
  const words = new Map<string, number>()
  for (const match of read) if (match) words.set(match[1].toLowerCase(), (words.get(match[1].toLowerCase()) ?? 0) + 1)
  const [word, count] = [...words].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  if (count < chapters.length * 0.6) return chapters
  return chapters.map((chapter, index) => {
    const match = read[index]
    return match && match[1].toLowerCase() === word ? { ...chapter, number: Number(match[2]) } : chapter
  })
}
