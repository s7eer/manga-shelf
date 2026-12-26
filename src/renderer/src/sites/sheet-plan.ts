/** How the sheet of sites is laid out: slices in lines, a language after the other. The more sites, the wider the sheet and the lower its slices, so that it does not scroll. Pure. */
import type { SourceInfo } from '../../../shared/sources'
import { clamp } from '../home/day-page'

type Language = SourceInfo['language']
const ORDER: Language[] = ['ar', 'en', 'multi']
/** A slice with the gap after it, and what the sheet has around them. */
const SLICE = 80, GAP = 8, AROUND = 66
/** Words under a slice, the name of a language over a line, the space between two lines, and what is above and below them all. */
const WORDS = 42, NAMED = 32, BETWEEN = 12, ENDS = 62
/** Slices are as high as this for so many lines. */
const TALL = [104, 104, 88, 72], LOWEST = 34, LOW = 70

export interface SheetCell<T> { site: T; /** The first one of its language. */ starts: Language | null }
export interface SheetPlan<T> { columns: number; tall: number; /** Too low for two lines of words on a slice. */ low: boolean; rows: SheetCell<T>[][] }

/** `flow`: a language goes on in the line of the last one, even where it then runs over two. */
function lines<T extends { language: Language }>(groups: readonly T[][], columns: number, flow: boolean): SheetCell<T>[][] {
  const rows: SheetCell<T>[][] = [[]]
  for (const group of groups) group.forEach((site, i) => {
    const left = columns - rows.at(-1)!.length
    if (!left || (!i && !flow && left < Math.min(group.length, columns))) rows.push([])
    rows.at(-1)!.push({ site, starts: i ? null : site.language })
  })
  // The plate that adds a site stands at the end.
  if (rows.at(-1)!.length === columns) rows.push([])
  return rows
}

/** `room`: from the page's edge to the end of the plate that opens it, and from there to the foot of the window. */
export function planSheet<T extends { language: Language }>(sites: readonly T[], room: { wide: number; high: number }): SheetPlan<T> {
  const groups = ORDER.map((language) => sites.filter((site) => site.language === language)).filter((group) => group.length)
  const columns = clamp(3, Math.max(8, ...(sites.length > 24 ? [14] : groups.map((group) => group.length))), Math.floor((room.wide - AROUND + GAP) / SLICE))
  const [rows] = [false, true].map((flow) => lines(groups, columns, flow)).sort((a, b) => a.length - b.length)
  const named = rows.slice(1).filter((row) => row.some(({ starts }) => starts)).length
  const tall = clamp(LOWEST, Math.floor((room.high - ENDS - named * NAMED - (rows.length - 1 - named) * BETWEEN) / rows.length - WORDS), TALL[rows.length - 1] ?? 60)
  return { columns, tall, low: tall < LOW, rows }
}
