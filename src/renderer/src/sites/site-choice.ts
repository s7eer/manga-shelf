/**
 * What the page of sites shows: in which order, of which kind, in which language, from which sites. It is what the feed is
 * asked for, and it stays until somebody changes it. Pure, but for keeping it.
 */
import { FEED_KINDS, readFeedAsk, type FeedAsk, type FeedKind } from '../../../shared/feed'
import { KIND_NAMES } from '../../../shared/kinds'
import { hasNovels, type SourceId, type SourceInfo } from '../../../shared/sources'
import { LANGUAGE_NAME, shortName } from './names'

export type Choice = FeedAsk
export type Site = Pick<SourceInfo, 'id' | 'name' | 'language' | 'novels' | 'alsoNovels'>
type Language = Choice['language']

/** New, of every kind, from everywhere. */
export const EVERYTHING: Choice = { order: 'new', kind: null, language: null, sites: null }

/** The words on the line, in their order. */
export const KIND_CHOICES: readonly { value: FeedKind | null; label: string }[] = [{ value: null, label: 'Everything' }, ...FEED_KINDS.map((kind) => ({ value: kind, label: KIND_NAMES[kind] }))]
export const LANGUAGE_CHOICES: readonly { value: Language; label: string }[] = [{ value: 'ar', label: 'Arabic' }, { value: 'en', label: 'English' }, { value: null, label: 'Both' }]

const hasKind = (site: Site, kind: Choice['kind']): boolean => !kind || (kind === 'novel' ? hasNovels(site) : !site.novels)
const isIn = (site: Site, language: Language): boolean => !language || site.language === 'multi' || site.language === language

/** The sites the works come from now. In colour on the page means exactly these, everywhere. */
export const sitesFor = <T extends Site>(sites: readonly T[], { kind, language, sites: chosen }: Choice): T[] =>
  sites.filter((site) => hasKind(site, kind) && isIn(site, language) && (!chosen || chosen.includes(site.id)))

/** The last press wins: what does not go with it gives way. So no press leads to an empty page. */
export function chooseWord(sites: readonly Site[], choice: Choice, change: { kind: Choice['kind'] } | { language: Language }): Choice {
  const next = { ...choice, ...change }
  for (const other of ['sites', 'kind' in change ? 'language' : 'kind'] as const) if (!sitesFor(sites, next).length) next[other] = null
  return next
}

/**
 * The first press on a site means this one alone, the next ones add a site or take it out again; without any it is all of them.
 * The name of a language stands for all of its sites. `only`: this one alone, whatever was chosen.
 */
export function chooseSites(sites: readonly Site[], choice: Choice, ids: readonly SourceId[], only = false): Choice {
  const now = new Set(only ? [] : choice.sites ?? [])
  const leaves = ids.length > 0 && ids.every((id) => now.has(id))
  for (const id of ids) if (leaves) now.delete(id); else now.add(id)
  const next: Choice = { ...choice, sites: now.size && now.size < sites.length ? sites.flatMap(({ id }) => (now.has(id) ? [id] : [])) : null }
  // What was pressed is to be seen, and so is what is left.
  const wanted = sites.filter(({ id }) => (leaves ? now : new Set(ids)).has(id))
  if (wanted.length && !wanted.some((site) => hasKind(site, next.kind))) next.kind = null
  if (wanted.length && !wanted.some((site) => isIn(site, next.language))) next.language = null
  return sitesFor(sites, next).length ? next : { ...next, kind: null, language: null }
}

/** Sites that were removed leave the choice. */
export function withoutGone(sites: readonly Site[], choice: Choice): Choice {
  if (!choice.sites || !sites.length) return choice
  const here = choice.sites.filter((id) => sites.some((site) => site.id === id))
  return here.length === choice.sites.length ? choice : { ...choice, sites: here.length ? here : null }
}

/** Why there are no works: nothing just now, or no site that could have some. Whoever has only a few sites meets that soon. */
export function noWorksWords(sites: readonly Site[], choice: Choice): string {
  if (sitesFor(sites, choice).length) return 'Nothing here now'
  const { kind, language } = choice, spoken = language && LANGUAGE_NAME[language]
  return `None of your sites ${kind ? `has ${KIND_NAMES[kind].toLowerCase()}` : 'is'}${spoken ? ` in ${spoken}` : ''}`
}

/** How many sites, or which one: a name says more than "1 site". */
export const siteWords = (sites: readonly Site[]): string => (sites.length === 1 ? shortName(sites[0].name) : `${sites.length} sites`)

const KEY = 'manga-shelf:sites-choice'
export function readChoice(): Choice {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Choice> | null
    return raw ? { ...readFeedAsk(raw), order: raw.order === 'popular' ? 'popular' : 'new' } : EVERYTHING
  } catch { return EVERYTHING }
}
export function keepChoice(choice: Choice): void {
  try { localStorage.setItem(KEY, JSON.stringify(choice)) } catch { /* it counts until the app closes */ }
}
