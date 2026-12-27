/** What the page without a site says while an address is worked out, and what came of it. Pure, no React. */
import type { SampleWork, SiteCheck, SiteProblem, SiteStep, SiteStepState } from '../../../shared/sites'
import { setName, widthOf, type SetName } from '../home/day-page'
import { LANGUAGE_NAME, shortName } from './names'

type Lines = readonly [string, string]
export const EMPTY: Lines = ['Your sites', 'go here']

/** Each slice of the page is a step, in this order. */
export const STEPS: readonly { id: SiteStep; name: string; now: Lines }[] = [
  { id: 'open', name: 'Site', now: ['Opening', 'the site'] }, { id: 'works', name: 'Series', now: ['Finding', 'series'] }, { id: 'search', name: 'Search', now: ['Trying', 'the search'] },
  { id: 'chapters', name: 'Chapters', now: ['Finding', 'chapters'] }, { id: 'pages', name: 'Pages', now: ['Opening', 'a page'] }
]
/** Why it did not go on, and at which step that shows when the check does not say it. */
const PROBLEMS: Record<SiteProblem, { says: Lines; at: SiteStep }> = {
  'bad-address': { says: ['Not an', 'address'], at: 'open' }, 'already-added': { says: ['Already', 'yours'], at: 'open' }, unreachable: { says: ['No', 'answer'], at: 'open' }, certificate: { says: ['Wrong', 'certificate'], at: 'open' }, 'human-check': { says: ['Human', 'check'], at: 'open' },
  refused: { says: ['Apps not', 'allowed'], at: 'open' }, 'explicit-site': { says: ['Adult', 'site'], at: 'works' }, 'no-works': { says: ['No series', 'found'], at: 'works' }, 'no-chapters': { says: ['No chapters', 'found'], at: 'chapters' }, 'no-pages': { says: ['No pages', 'found'], at: 'pages' }
}

/** Letters stand a little closer than they are cut. */
const wideOf = (line: string): number => widthOf(line) - 0.02 * line.length
/** The longest line there is, in letters of one size: all of them are set in one size, so that they do not jump from step to step. */
export const LONGEST = Math.max(...[EMPTY, ...STEPS.map(({ now }) => now), ...Object.values(PROBLEMS).map(({ says }) => says)].flat().map(wideOf))
/** The name of a site in that size, on lines as short as those, or in a smaller one when it is longer. */
export function nameLines(name: string): SetName {
  const set = (room: number): SetName => setName(shortName(name), room, 3.3, 1, { lines: 3 }), short = set(LONGEST * 0.7)
  return short.size === 1 ? short : set(LONGEST)
}

export type SliceState = '' | 'is-done' | 'is-now' | 'is-stop'
export interface Standing { says: Lines; slices: SliceState[] }

/** Where the check is. */
export function standing(steps: Partial<Record<SiteStep, SiteStepState>>, problem?: SiteProblem): Standing {
  const states = STEPS.map(({ id }) => steps[id]), running = states.lastIndexOf('running')
  if (!problem) {
    const now = running < 0 ? Math.max(0, states.findIndex((state) => state === undefined)) : running
    return { says: STEPS[now].now, slices: states.map((state, at) => (state === 'ok' ? 'is-done' : at === now ? 'is-now' : '')) }
  }
  const { says, at } = PROBLEMS[problem], failed = states.indexOf('failed'), stop = failed < 0 ? STEPS.findIndex(({ id }) => id === at) : failed
  // One that came through before counts, also a search that is not there: then its slice stays dark.
  return { says, slices: states.map((state, index) => (index === stop ? 'is-stop' : index < stop && state === 'ok' ? 'is-done' : '')) }
}

/** "Sharp pages, English." and what one should know before it is added. */
export function factsOf({ site, novels, pageWidth = 0, gaps, partly }: SiteCheck): string {
  if (!site) return ''
  const sharp = pageWidth >= 1400 ? 'Very sharp pages' : pageWidth >= 1000 ? 'Sharp pages' : pageWidth >= 650 ? 'Good pages' : 'Small pages'
  const notes = [...(site.recipe.search || site.recipe.index ? [] : ['It has no search.']), ...(gaps ? ['Some chapters are missing from its lists.'] : []), ...(partly ? ['Some of its chapters did not open.'] : [])]
  return [`${novels ? 'Novels' : sharp}, ${LANGUAGE_NAME[site.language]}${notes.length ? '.' : ''}`, ...notes].join(' ')
}

/** "Chapter 16", as far as the list of the site names one. */
export const chapterOf = ({ latestChapter }: SampleWork): string => (latestChapter ? latestChapter.split(/ [-:–] |: /)[0] : '')
