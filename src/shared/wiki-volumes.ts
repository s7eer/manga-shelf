/**
 * Chapter-to-volume split from English Wikipedia wikitext ("List of … chapters" pages).
 * Pure functions: no network, no Electron. Reads {{Graphic novel list}} templates
 * (VolumeNumber + ChapterList…) and counts the whole-number chapters in each volume.
 */
import { normalizeTitle } from './online'

export interface WikiVolume {
  volume: number
  chapters: number
}

interface Group {
  headings: string[]
  volumes: WikiVolume[]
}

/** Remove references, comments and <br> noise that hide the template structure. */
function clean(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, '')
}

/** Index just past the "}}" that closes the template opening at `start` ("{{"), or -1. */
function templateEnd(text: string, start: number): number {
  let depth = 0
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { depth++; i++ }
    else if (text[i] === '}' && text[i + 1] === '}') {
      depth--; i++
      if (depth === 0) return i + 1
    }
  }
  return -1
}

/** Split a template body on top-level pipes (not inside {{…}} or [[…]]). */
function splitTopLevel(body: string): string[] {
  const parts: string[] = []
  let braces = 0
  let links = 0
  let current = ''
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2)
    if (two === '{{') { braces++; current += two; i++; continue }
    if (two === '}}' && braces > 0) { braces--; current += two; i++; continue }
    if (two === '[[') { links++; current += two; i++; continue }
    if (two === ']]' && links > 0) { links--; current += two; i++; continue }
    if (body[i] === '|' && braces === 0 && links === 0) { parts.push(current); current = ''; continue }
    current += body[i]
  }
  parts.push(current)
  return parts
}

/** Named parameters of a template given its full text "{{Name|a=1|b=2}}". */
function templateParams(template: string): { name: string; params: Map<string, string>; positional: string[] } {
  const parts = splitTopLevel(template.slice(2, -2))
  const name = parts.shift()!.trim()
  const params = new Map<string, string>()
  const positional: string[] = []
  for (const part of parts) {
    const named = /^\s*([A-Za-z][A-Za-z0-9 _]*?)\s*=([\s\S]*)$/.exec(part)
    if (named) params.set(named[1].toLowerCase().replace(/[\s_]+/g, ''), named[2].trim())
    else positional.push(part)
  }
  return { name, params, positional }
}

/** Every template in `text` whose name matches `name` (case-insensitive), as [start, end) ranges. */
function findTemplates(text: string, name: RegExp): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = []
  const opener = /\{\{\s*([^|{}]+?)\s*(?=\||\}\})/g
  let match: RegExpExecArray | null
  while ((match = opener.exec(text))) {
    const end = templateEnd(text, match.index)
    if (end < 0) continue
    if (name.test(match[1])) {
      found.push({ start: match.index, end })
      opener.lastIndex = end
    }
  }
  return found
}

const NUMBERED_LIST = /^(numbered list|ordered list)$/i

/** A chapter label counts as one whole chapter unless it is numbered with a fraction or marked as an extra. */
function isWholeChapter(label: string): boolean {
  const text = label.replace(/^[\s*#:]+/, '').replace(/'''?/g, '').trim()
  if (!text) return false
  const number = /^(?:chapter|ch\.?|episode|act|file|#)?\s*(\d+(?:\.\d+)?)/i.exec(text)
  if (number) return Number.isInteger(Number(number[1]))
  return !/^(extra|bonus|special|omake|side ?story|prologue|epilogue|afterword|interlude)/i.test(text.replace(/^["“{]+(nihongo\|)?["“]?/i, ''))
}

/** Count the whole-number chapters in one ChapterList parameter value. */
export function countChapters(value: string): number {
  let count = 0
  let rest = value
  for (const range of findTemplates(value, NUMBERED_LIST).reverse()) {
    const { positional } = templateParams(value.slice(range.start, range.end))
    count += positional.filter((item) => item.trim() && isWholeChapter(item)).length
    rest = rest.slice(0, range.start) + rest.slice(range.end)
  }
  for (const line of rest.split('\n')) {
    if (/^\s*[*#]/.test(line) && isWholeChapter(line)) count++
  }
  const items = rest.match(/<li\b[^>]*>[\s\S]*?(?=<li\b|<\/ol>|<\/ul>|$)/gi) ?? []
  count += items.filter((item) => isWholeChapter(item.replace(/<[^>]+>/g, ''))).length
  return count
}

function readGroups(wikitext: string): Group[] {
  const text = clean(wikitext)
  const headingRe = /^(={2,6})\s*(.+?)\s*\1\s*$/gm
  const headings: { at: number; title: string }[] = []
  let h: RegExpExecArray | null
  while ((h = headingRe.exec(text))) headings.push({ at: h.index, title: h[2] })

  const groups: Group[] = []
  let currentHeading = -2
  for (const range of findTemplates(text, /^graphic novel list$/i)) {
    const { params } = templateParams(text.slice(range.start, range.end))
    const volume = Number((params.get('volumenumber') ?? '').replace(/[^\d.]/g, ''))
    if (!Number.isInteger(volume) || volume < 1) continue
    let chapters = 0
    for (const [key, value] of params) if (key.startsWith('chapterlist')) chapters += countChapters(value)
    let headingIndex = -1
    for (let i = 0; i < headings.length && headings[i].at < range.start; i++) headingIndex = i
    if (headingIndex !== currentHeading || !groups.length) {
      groups.push({ headings: headingIndex >= 0 ? [headings[headingIndex].title] : [], volumes: [] })
      currentHeading = headingIndex
    }
    groups[groups.length - 1].volumes.push({ volume, chapters })
  }

  // Parts of one series under separate headings ("Part I", "Part II") continue the numbering: join them.
  const merged: Group[] = []
  for (const group of groups) {
    const previous = merged[merged.length - 1]
    const last = previous?.volumes[previous.volumes.length - 1]?.volume
    if (previous && last !== undefined && group.volumes[0]?.volume === last + 1) {
      previous.volumes.push(...group.volumes)
      previous.headings.push(...group.headings)
    } else merged.push({ headings: [...group.headings], volumes: [...group.volumes] })
  }
  return merged
}

/** The words of a heading, without the link they may be and without italics. */
const plainHeading = (heading: string): string => heading.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '')

function headingScore(group: Group, title: string): number {
  const wanted = normalizeTitle(title)
  let best = 0
  for (const heading of group.headings) {
    const key = normalizeTitle(plainHeading(heading))
    if (!key) continue
    if (key === wanted) best = Math.max(best, 3)
    else if (wanted.length >= 4 && (key.includes(wanted) || wanted.includes(key))) best = Math.max(best, key.length >= 4 ? 1 : 0)
  }
  return best
}

/** The best heading match; ties go to the group with the most chapters (the main series on its own page). */
function bestGroup(wikitext: string, title: string): Group | undefined {
  const groups = readGroups(wikitext).filter((group) => group.volumes.some((v) => v.chapters > 0))
  const total = (group: Group) => group.volumes.reduce((n, v) => n + v.chapters, 0)
  return groups.sort((a, b) => headingScore(b, title) - headingScore(a, title) || total(b) - total(a))[0]
}

function volumesOf(group: Group): WikiVolume[] | null {
  const volumes = [...group.volumes].sort((a, b) => a.volume - b.volume)

  // Volumes must run 1, 2, 3… with chapters in each; trailing volumes without a list yet are dropped.
  while (volumes.length && volumes[volumes.length - 1].chapters === 0) volumes.pop()
  if (!volumes.length) return null
  for (let i = 0; i < volumes.length; i++) {
    if (volumes[i].volume !== i + 1 || volumes[i].chapters <= 0) return null
  }
  return volumes
}

/** Volumes of the series best matching `title`, sorted, or null when nothing reliable is found. */
export function parseWikiVolumes(wikitext: string, title: string): WikiVolume[] | null {
  const group = bestGroup(wikitext, title)
  return group ? volumesOf(group) : null
}

/** What a page is about: "List of One Piece chapters (187–388)" is about One Piece. */
const subjectOf = (page: string): string => LIST_PAGE.exec(page)?.[1] ?? page

/**
 * The same split, with what the list is called on its page: by the heading over it when that is a name,
 * else by the page. A spin-off is found on the page of its parent, whose volumes are not its own.
 */
export function readVolumeList(wikitext: string, title: string, page: string): { volumeMap: number[]; names: string[] } | null {
  const group = bestGroup(wikitext, title)
  const volumes = group && volumesOf(group)
  if (!volumes) return null
  const headings = group.headings.map(plainHeading)
  return { volumeMap: volumes.map((v) => v.chapters), names: headingScore(group, title) > 0 ? headings : [subjectOf(page), ...headings] }
}

/** Chapters per volume for `title`, e.g. [10, 12, 12, …], or null. */
export function parseVolumeSplit(wikitext: string, title: string): number[] | null {
  return parseWikiVolumes(wikitext, title)?.map((v) => v.chapters) ?? null
}

const LIST_PAGE = /^list of (.+?) (?:manga )?(?:chapters|volumes)\b/i

/**
 * Wikipedia pages worth parsing for `title`, best first, from search result titles.
 * Prefers "List of <title> chapters"; a page for a parent series ("List of Tokyo Ghoul
 * chapters" for "Tokyo Ghoul:re") also qualifies, as does the series article itself.
 */
export function rankChapterPages(titles: string[], title: string): string[] {
  const wanted = normalizeTitle(title)
  if (!wanted) return []
  const scored: { page: string; score: number }[] = []
  for (const page of titles) {
    const list = LIST_PAGE.exec(page)
    const core = normalizeTitle(list ? list[1] : page)
    if (!core) continue
    let score = 0
    if (core === wanted) score = list ? 4 : 1.5
    else if (list && core.length >= 4 && (wanted.startsWith(core) || core.startsWith(wanted))) score = 3
    else if (list && core.length >= 4 && (wanted.includes(core) || core.includes(wanted))) score = 2
    if (score) scored.push({ page, score })
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.page)
}

/**
 * The parts of a long chapter list ("List of One Piece chapters (187–388)"), in
 * order, when the page only points to them. Empty when the page has its own list.
 */
export function chapterListParts(wikitext: string, page: string): string[] {
  if (/\{\{\s*graphic novel list/i.test(wikitext)) return []
  const base = page.replace(/\s*\([^)]*\)\s*$/, '').replace(/_/g, ' ').trim()
  const found = wikitext.replace(/_/g, ' ').matchAll(/(?:\[\[|\{\{\s*:|\{\{\s*main\s*\||\|)\s*(List of [^|\]}#]+? \([^)]*\d[^)]*\))\s*(?=[|\]}#])/gi)
  const parts = [...found].map((match) => match[1].trim()).filter((title) => title.toLowerCase().startsWith(base.toLowerCase()))
  return [...new Set(parts)].slice(0, 12)
}
