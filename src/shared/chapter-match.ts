/**
 * Which chapter of a work on another site is which chapter here. Sites agree on most numbers, and
 * then again they do not:
 * a list begins in the middle, the beginning of a story is "0A" here and "Prologue 1" there, one
 * site counts anew in every season, one has in four pieces what is one chapter elsewhere.
 *
 * Chapters are put into groups by their whole number: 20, 20.5 and 20.6 belong together. First the
 * groups find each other, then the chapters inside them. What has no partner is named and never
 * guessed. A person can show one chapter that is the same (`anchor`), and the rest follows from it.
 */
import { orderChapters, seasonOf, seasonsOf, wordsOf } from './chapter-order'
import type { SourceChapter } from './sources'
import type { Chapter } from './types'

/** The same part of the story, cut in another way: "21" on one side, "21.1" to "21.4" on the other. In reading order. */
export interface Cut {
  /** Keys of the chapters here. */
  here: string[]
  there: SourceChapter[]
  /** Every one of them is the whole chapter: it was uploaded more than once. */
  copies?: true
}

export interface ChapterMatch {
  /** The very same chapter, by its key here. */
  same: ReadonlyMap<string, SourceChapter>
  cut: Cut[]
  /** Here and not there, in reading order. */
  gone: string[]
  /** There, but its site keeps it locked for now. */
  locked: string[]
  /** There and not here, in reading order. */
  more: SourceChapter[]
  /** Everything before the chapter that was shown, where the two lists count too differently to say more. What is surely the same all the same stands in `same` too. */
  before?: Cut
  /** Nothing says how the two lists belong together: only a person can show where to go on. */
  unsure?: true
}

export interface MatchOptions {
  novel?: boolean
  /** A person says that these two are the same chapter. */
  anchor?: { key: string; url: string }
}

/** From here on what stands behind the point is an extra ("20.5"); below it is a piece of the chapter ("20.2"). */
const EXTRA = 0.45
/** So far apart two lists can count because of a prologue. More is another way of counting altogether. */
const NEAR = 3

interface Entry<T> { of: T; title: string; number: number | null; at: number }
interface Group<T> {
  season: number
  whole: number
  members: Entry<T>[]
  /** What came out after it and has no number. */
  extras: Entry<T>[]
  /** Only what stands before the first number of its season. */
  opening: boolean
}

function groupsOf<T>(entries: readonly Entry<T>[], seasons: readonly number[] | null): Group<T>[] {
  const groups = new Map<string, Group<T>>()
  let last: Group<T> | null = null
  const groupAt = (season: number, whole: number): Group<T> => {
    const name = `${season}|${whole}`
    let group = groups.get(name)
    if (!group) groups.set(name, group = { season, whole, members: [], extras: [], opening: true })
    return group
  }
  for (const [index, entry] of entries.entries()) {
    const season = seasons?.[index] ?? 0
    if (entry.number !== null) {
      last = groupAt(season, Math.floor(entry.number))
      last.opening = false
      last.members.push(entry)
    } else if (!last || last.season !== season || last.opening) {
      last = groupAt(season, 0)
      last.members.push(entry)
    } else last.extras.push(entry)
  }
  return [...groups.values()]
}

type Place<T> = (group: Group<T>) => number | null

/** A list in seasons, counted through from 1. `zeros`: a chapter 0 at the beginning of a season counts as one, too. */
function countThrough<T>(groups: readonly Group<T>[], zeros: boolean): { place: Place<T>; last: number } {
  const start = new Map<number, number>()
  let last = 0
  for (const season of [...new Set(groups.map((group) => group.season))].sort((a, b) => a - b)) {
    const wholes = groups.filter((group) => group.season === season).map((group) => group.whole)
    const first = zeros && wholes.includes(0) ? 0 : 1
    start.set(season, last - first + 1)
    last += Math.max(...wholes) - first + 1
  }
  return { place: ({ season, whole }) => (whole === 0 && !zeros ? null : whole + start.get(season)!), last }
}

const lastWhole = <T>(groups: readonly Group<T>[]): number => groups.reduce((top, { whole }) => Math.max(top, whole), 0)

/** Counted through, are the chapters 0 counted as well? Yes, unless the other list ends exactly where it says no. */
function throughLike<T, U>(groups: readonly Group<T>[], other: readonly Group<U>[]): Place<T> {
  const [all, without] = [countThrough(groups, true), countThrough(groups, false)]
  return (without.last === lastWhole(other) && all.last !== without.last ? without : all).place
}

const fraction = <T>({ number }: Entry<T>): number => (number === null ? 0 : Math.round((number - Math.floor(number)) * 1000) / 1000)
const isExtra = <T>(entry: Entry<T>): boolean => fraction(entry) >= EXTRA

interface Found<T, U> {
  same: [Entry<T>, Entry<U>][]
  cut: { here: Entry<T>[]; there: Entry<U>[]; copies: boolean }[]
}

/** Takes what fits out of both lists. */
function take<T, U>(here: Entry<T>[], there: Entry<U>[], fits: (one: Entry<T>, other: Entry<U>) => boolean, same: Found<T, U>['same']): void {
  for (const one of [...here]) {
    const at = there.findIndex((other) => fits(one, other))
    if (at < 0) continue
    same.push([one, there.splice(at, 1)[0]])
    here.splice(here.indexOf(one), 1)
  }
}
/** What is left is as much on both sides: then it goes by its order. */
function takeInOrder<T, U>(here: Entry<T>[], there: Entry<U>[], same: Found<T, U>['same']): void {
  if (here.length === there.length) take(here, there, () => true, same)
}

/** The chapters of one number on both sides. `sure`: somebody said that these two are the same. */
function pairGroup<T, U>(here: Group<T>, there: Group<U>, { same, cut }: Found<T, U>, sure?: [Entry<T>, Entry<U>]): void {
  if (sure) same.push(sure)
  const [mine, theirs] = [here.members.filter((entry) => entry !== sure?.[0]), there.members.filter((entry) => entry !== sure?.[1])]
  // 20, 20.5 and 20.6 are 20.1, 20.2 and 20.5 elsewhere. One alone is not enough: a chapter is not its own extra.
  if (mine.length > 1) takeInOrder(mine, theirs, same)
  const pieces: [Entry<T>[], Entry<U>[]] = [mine.filter((entry) => !isExtra(entry)), theirs.filter((entry) => !isExtra(entry))]
  const others: [Entry<T>[], Entry<U>[]] = [mine.filter(isExtra), theirs.filter(isExtra)]
  if (pieces[0].length === pieces[1].length) takeInOrder(...pieces, same)
  else if (pieces[0].length && pieces[1].length) {
    const alone = pieces[0].length === 1 ? pieces[0][0] : pieces[1].length === 1 ? pieces[1][0] : null
    cut.push({ here: [...pieces[0]], there: [...pieces[1]], copies: !!alone && [...pieces[0], ...pieces[1]].every((entry) => entry.number === alone.number) })
  }
  take(...others, (one, other) => fraction(one) === fraction(other), same)
  takeInOrder(...others, same)
  const loose: [Entry<T>[], Entry<U>[]] = [here.extras.filter((entry) => entry !== sure?.[0]), there.extras.filter((entry) => entry !== sure?.[1])]
  take(...loose, (one, other) => wordsOf(one.title) === wordsOf(other.title), same)
  takeInOrder(...loose, same)
  // "Extra" on one site is 129.5 on another.
  if (others[0].length + others[1].length === 1 && loose[0].length + loose[1].length === 1) {
    takeInOrder([...others[0], ...loose[0]], [...others[1], ...loose[1]], same)
  }
}

/** Where every group of both lists stands, so that the same place is the same chapter; null when nobody can say. */
function placesOf<T, U>(here: readonly Group<T>[], there: readonly Group<U>[], seasons: { here: number | null; there: number | null; counts: 'both' | 'here' | 'there' | null }): { here: Place<T>; there: Place<U> } | null {
  const { counts } = seasons
  /** Season and number in one. */
  const named = (season?: number) => (group: { season: number; whole: number }): number => (season ?? group.season) * 100_000 + group.whole
  const plain = ({ whole }: { whole: number }): number => whole
  if (counts === 'both') return { here: named(), there: named() }
  if (counts === 'here') return seasons.there !== null ? { here: named(), there: named(seasons.there) } : { here: throughLike(here, there), there: fromOne(there) }
  if (counts === 'there') return seasons.here !== null ? { here: named(seasons.here), there: named() } : { here: fromOne(here), there: throughLike(there, here) }
  return (seasons.here ?? 1) === (seasons.there ?? 1) ? { here: plain, there: plain } : null
}
/** A list that counts through, from 1 also where it begins with a chapter 0. */
function fromOne<T>(groups: readonly Group<T>[]): Place<T> {
  const shift = groups.some(({ whole }) => whole === 0) ? 1 : 0
  return ({ whole }) => whole + shift
}

/** What there is of a number, to be compared with the other list. Null when that alone does not say which is which. */
function piecesOf<T>({ members, extras, opening }: Group<T>): string | null {
  const parts = members.map(fraction)
  return opening || parts[0] !== 0 || new Set(parts).size < parts.length ? null : JSON.stringify([parts, extras.map(({ title }) => wordsOf(title))])
}

interface Shown<T> { groups: readonly Group<T>[]; place: Place<T>; group: Group<T>; entry: Entry<T> }

/**
 * The numbers before a chapter that was shown, where the lists do not lie equally far apart everywhere: back from it one by
 * one, as long as both sides have the number and the same pieces of it. An extra that only one of them has may be a chapter
 * with a number of its own on the other, and then the distance is another one from there on. When both begin with the
 * beginning of the story, it has grown somewhere in between, and nobody can say where.
 */
function surelyBefore<T, U>(here: Shown<T>, there: Shown<U>, isKnown: (entry: Entry<U>) => boolean): [Group<T>, Group<U>][] {
  const fromBeginning = <V>({ groups, place }: Shown<V>): boolean => groups.some((group) => place(group)! <= NEAR)
  const isWhole = <V>({ group, entry }: Shown<V>): boolean => group.members[0] === entry && entry.number === group.whole
  if (!isWhole(here) || !isWhole(there) || (fromBeginning(here) && fromBeginning(there))) return []
  const byPlace = <V>({ groups, place, group }: Shown<V>): Map<number | null, Group<V>> => new Map(groups.filter(({ season }) => season === group.season).map((other) => [place(other), other]))
  const [ours, theirs] = [byPlace(here), byPlace(there)]
  const pairs: [Group<T>, Group<U>][] = []
  for (let steps = 1; ; steps++) {
    const [one, other] = [ours.get(here.place(here.group)! - steps), theirs.get(there.place(there.group)! - steps)]
    if (!one || !other || piecesOf(one) === null || piecesOf(one) !== piecesOf(other) || [...other.members, ...other.extras].some(isKnown)) return pairs
    pairs.push([one, other])
  }
}

export function matchChapters(
  here: { title: string; chapters: readonly Chapter[] },
  there: { title: string; chapters: readonly SourceChapter[] },
  { novel = false, anchor }: MatchOptions = {}
): ChapterMatch {
  const everyone = here.chapters.map((chapter, at): Entry<Chapter> & { volume?: string } =>
    ({ of: chapter, title: chapter.label, number: Number.isFinite(chapter.number) ? chapter.number : null, at, volume: chapter.volume }))
  const theirs = orderChapters(there.chapters, { novel }).map(({ chapter }, at): Entry<SourceChapter> & { volume?: string } =>
    ({ of: chapter, title: chapter.title, number: chapter.number, at, volume: chapter.volume }))
  // A chapter that was read there before has its address from then: no number has to say which one it is.
  const byUrl = new Map(theirs.map((entry) => [entry.of.url, entry]))
  const again = everyone.flatMap((entry): [Entry<Chapter>, Entry<SourceChapter>][] => { const other = byUrl.get(entry.of.file); return other ? [[entry, other]] : [] })
  const mine = everyone.filter((entry) => !byUrl.has(entry.of.file))
  const [inHere, inThere] = [seasonsOf(mine), seasonsOf(theirs)]
  const [groups, others] = [groupsOf(mine, inHere), groupsOf(theirs, inThere)]
  const counts = inHere && inThere ? 'both' : inHere ? 'here' : inThere ? 'there' : null

  const found: Found<Chapter, SourceChapter> = { same: [], cut: [] }
  let before: ChapterMatch['before']
  let unsure = false
  const holds = <T>(group: Group<T>, entry: Entry<T>): boolean => group.members.includes(entry) || group.extras.includes(entry)
  const [one, other] = [anchor && mine.find(({ of }) => of.key === anchor.key), anchor && theirs.find(({ of }) => of.url === anchor.url)]
  if (one && other) {
    const shown = { here: groups.find((group) => holds(group, one))!, there: others.find((group) => holds(group, other))! }
    // Somebody showed one chapter that is the same: both lists are counted through, and lie so far apart everywhere.
    const place = inHere ? countThrough(groups, true).place : ({ whole }: { whole: number }) => whole
    const placeThere = inThere ? countThrough(others, true).place : ({ whole }: { whole: number }) => whole
    const [from, to] = [place(shown.here)!, placeThere(shown.there)!]
    const byPlace = new Map(others.map((group) => [placeThere(group), group]))
    // A prologue, or one season that is a work of its own: everything lies so far apart. Any other distance has grown on the way.
    const isEven = Math.abs(to - from) <= NEAR || (seasonOf(here.title) ?? 1) !== (seasonOf(there.title) ?? 1)
    for (const group of groups) {
      const at = place(group)!
      const partner = (isEven || at >= from) && byPlace.get(at + to - from)
      if (partner) pairGroup(group, partner, found, group === shown.here ? [one, other] : undefined)
    }
    if (!isEven) {
      const known = new Set(again.map(([, entry]) => entry))
      const sure = surelyBefore({ groups, place, group: shown.here, entry: one }, { groups: others, place: placeThere, group: shown.there, entry: other }, (entry) => known.has(entry))
      for (const [group, partner] of sure) pairGroup(group, partner, found)
      const earlier = <T>(entries: readonly Entry<T>[], group: Group<T>): Entry<T>[] => { const first = Math.min(...group.members.map(({ at }) => at)); return entries.filter(({ at }) => at < first) }
      before = { here: earlier(mine, shown.here).map(({ of }) => of.key), there: earlier(theirs, shown.there).map(({ of }) => of) }
    }
  } else {
    const places = placesOf(groups, others, { here: seasonOf(here.title), there: seasonOf(there.title), counts })
    unsure = !places
    if (places) {
      const byPlace = new Map(others.map((group) => [places.there(group), group]))
      for (const group of groups) {
        const at = places.here(group)
        const partner = at !== null && byPlace.get(at)
        if (partner) pairGroup(group, partner, found)
      }
    }
  }
  return told(everyone, theirs, withAgain(found, again), { before, unsure: unsure && !again.length })
}

/** Chapters known by their address come first. Another one that was found for the same chapter there only lends its marks. */
function withAgain<T, U>({ same, cut }: Found<T, U>, again: [Entry<T>, Entry<U>][]): Found<T, U> {
  const taken = new Set(again.map(([, other]) => other))
  return { same: [...again, ...same.filter(([, other]) => !taken.has(other))], cut: [...cut, ...same.filter(([, other]) => taken.has(other)).map(([one, other]) => ({ here: [one], there: [other], copies: true }))] }
}

/** The answer in keys and chapters. What is locked there cannot be read: it is no partner, but it is known. */
function told(
  mine: readonly Entry<Chapter>[], theirs: readonly Entry<SourceChapter>[], { same, cut }: Found<Chapter, SourceChapter>,
  { before, unsure }: { before?: Cut; unsure: boolean }
): ChapterMatch {
  const open = ({ of }: Entry<SourceChapter>): boolean => !of.locked
  const cuts = cut.map(({ here, there, copies }) => ({ here, there: there.filter(open), copies }))
  const locked = new Set([...same.filter(([, other]) => !open(other)).map(([entry]) => entry), ...cuts.filter(({ there }) => !there.length).flatMap(({ here }) => here)])
  const pairs = same.filter(([, other]) => open(other))
  const [usedHere, usedThere] = [new Set<string>(before?.here), new Set<SourceChapter>(before?.there)]
  for (const [entry, other] of same) { usedHere.add(entry.of.key); usedThere.add(other.of) }
  for (const { here, there } of cut) { for (const entry of here) usedHere.add(entry.of.key); for (const other of there) usedThere.add(other.of) }
  return {
    same: new Map(pairs.sort(([a], [b]) => a.at - b.at).map(([entry, other]) => [entry.of.key, other.of])),
    cut: cuts.filter(({ there }) => there.length).map(({ here, there, copies }) => ({ here: here.map(({ of }) => of.key), there: there.map(({ of }) => of), ...(copies ? { copies: true as const } : {}) })),
    gone: mine.filter(({ of }) => !usedHere.has(of.key)).map(({ of }) => of.key),
    locked: mine.filter((entry) => locked.has(entry)).map(({ of }) => of.key),
    more: theirs.filter((other) => open(other) && !usedThere.has(other.of)).map(({ of }) => of),
    ...(before ? { before: { ...before, there: before.there.filter((chapter) => !chapter.locked) } } : {}),
    ...(unsure ? { unsure: true as const } : {})
  }
}
