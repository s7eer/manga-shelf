/**
 * How leaning strips share a row: how many stand in it, how wide each is, and which one leads twice as wide. One row that
 * fills the window, and a wall of rows by groups, such as days. Pure, no React; lengths in px.
 */
import { clamp } from '../home/day-page'
import { digitsOf } from './cut-number'
import { slipOf } from './strip-picture'

/** How wide the row can be, from the foot of its first strip to the edge of the window, and how high the window is. */
export interface Room { wide: number; high: number }
/** `tall`: the first row of a page. `low`: the wall. `few`: what is opened under a row of the wall. */
export type StripSize = 'tall' | 'low' | 'few'

/** What one strip shows. `key` is the focus key of its button as well. */
export interface StripWork {
  key: string
  name: string
  /** The address of its cover as the window loads it. Null = it has none. */
  cover: string | null
  /** A picture that lies across, where one is known: taken where a strip is large. */
  art?: string | null
  /** Cut out of the picture: "291", "31.5". */
  number?: string | null
  /** Work page of a site strip, for a missing number only. */
  workUrl?: string
  /** Under the name, the important one first. A green stroke stands before what is `new` to the reader, a red one before where they are. */
  lines?: readonly { text: string; mark?: 'new' | 'here' }[]
  /** It was there before: quieter. */
  seen?: boolean
  /** It cannot be opened now: without colour. */
  away?: boolean
}

/** What stands in a row. `over`: words above it, with a line down to it: the first of a day says "Today". */
export type Slot = { key: string; over?: string } & (
  | { kind: 'work'; work: StripWork; weight?: number }
  /** The red line. Without words it stands alone. */
  | { kind: 'line'; words?: string; when?: string }
  /** What few know, behind one plate: how many, and some of their covers. `words`: what else they are than "lesser known". */
  | { kind: 'rest'; count: number; covers: readonly string[]; words?: string }
  /** The place of something that is on its way, and one that nothing came for. */
  | { kind: 'bone' | 'gap'; weight?: number })

/** Between two strips: --s2 in styles/system.css. */
export const GAP = 8
/** `share` of the window's height, `most` of it in px, and the slimmest a strip gets. */
const SIZES = { tall: { share: 0.35, most: 400, least: 130 }, low: { share: 0.18, most: 210, least: 108 }, few: { share: 0.12, most: 140, least: 80 } } as const
/** In a row that goes on past the edge of the window. */
const LONG = 150
/** The red line with its words, and alone; in px, and in strips of a wall. */
const LINE = { words: 134, bare: 36 }, THICK = { words: 1.2, bare: 0.4 }
/** The best known one stands this much wider than the others. */
export const LEADER = 1.9
/** From here on a strip leads: a larger number, a larger name, and the picture that lies across. */
const LEADS = 1.8

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)
export const highOf = (size: StripSize, window: number): number => Math.round(Math.min(window * SIZES[size].share, SIZES[size].most))
const weightOf = (slot: Slot): number => (slot.kind === 'line' ? 0 : slot.kind === 'rest' ? 1 : slot.weight ?? 1)

/** How many strips the first row of a page takes before it goes on past the edge of the window. */
export const inFirstRow = (room: Room): number => clamp(4, Math.round(room.wide / 190), 8)

export interface PlacedSlot {
  slot: Slot; wide: number; leads: boolean
  /** How wide the name over it may be: up to the next one in its row, or to the red line. Without this nothing is in its way. */
  room?: number
}
export interface RowPlan {
  high: number
  /** The size of its digits. */
  digits: number
  places: PlacedSlot[]
  /** Its strips do not get thinner: it goes on past the edge of the window. */
  long: boolean
  /** All of it, with the lean of the last one. */
  wide: number
}

/** The widths in one row. They fill it, but a few strips do not get wider than twice what they need. */
export function rowPlan(slots: readonly Slot[], room: Room, size: StripSize): RowPlan {
  const { least } = SIZES[size], high = highOf(size, room.high), slip = slipOf(high) + 2
  const lineOf = (slot: Slot): number => (slot.kind === 'line' ? (slot.words ? LINE.words : LINE.bare) : 0)
  const fixed = sum(slots.map(lineOf)) + GAP * Math.max(0, slots.length - 1), units = sum(slots.map(weightOf))
  const free = (room.wide - slip - fixed) / Math.max(1, units), long = size === 'tall' && free < least
  const unit = long ? LONG : clamp(1, free, least * 2)
  const places = slots.map((slot): PlacedSlot => ({ slot, wide: lineOf(slot) || unit * weightOf(slot), leads: weightOf(slot) >= LEADS }))
  places.forEach((place, at) => {
    const next = place.slot.over ? places.findIndex(({ slot }, i) => i > at && (!!slot.over || slot.kind === 'line')) : -1
    if (next > 0) place.room = sum(places.slice(at, next).map(({ wide }) => wide + GAP)) - GAP / 2
  })
  const strips = places.filter(({ slot }) => slot.kind !== 'line')
  return { high, digits: digitsOf(high, Math.min(...strips.map(({ wide }) => wide), least * 2)), places, long, wide: sum(places.map(({ wide }) => wide)) + GAP * Math.max(0, slots.length - 1) + slip }
}

/** How many strips stand in one row of the wall. */
export const perRow = (room: Room, size: StripSize = 'low'): number =>
  Math.max(3, Math.floor((room.wide - slipOf(highOf(size, room.high)) - 2 + GAP) / (SIZES[size].least + GAP)))

export interface WallGroup {
  key: string
  /** Stands over its first strip: "Today". */
  name?: string
  /** What many know, the best known first. */
  known: readonly StripWork[]
  /** What few know. They fill a row that would not be full, the others wait behind one plate. */
  rest?: readonly StripWork[]
  /** How many few know, where that is more than `rest` holds. */
  count?: number
  /** The red line stands before it. */
  line?: { words?: string; when?: string }
  /** The first one stands wide in any case, or in none. Else only where the group nearly fills a row. */
  leads?: boolean
  /** The free places of its last row are kept: `bone` = more is on its way, and `rest` waits as well, with at least one place for it. `gap` = nothing came any more. */
  fills?: 'bone' | 'gap'
  /** It goes on with the group above it: in a row of its own, however empty the last one is, and only in full ones while others follow. */
  apart?: boolean
}
export interface WallRow { key: string; slots: Slot[] }

/**
 * Groups in rows. A group begins a row of its own, unless the last one is still a good part empty. The best known work of a group
 * stands wide before the others. `more`: other works follow later, so what does not fill its row waits for them.
 */
export function wallRows(groups: readonly WallGroup[], room: Room, { size = 'low', more = false }: { size?: StripSize; more?: boolean } = {}): WallRow[] {
  const per = perRow(room, size), rows: (WallRow & { full: number })[] = []
  groups.forEach((group, at) => {
    const { known, line, fills } = group, rest = fills === 'bone' ? [] : group.rest ?? []
    if (!known.length && !rest.length) return
    const thick = line ? (line.words ? THICK.words : THICK.bare) : 0, open = rows.length ? per - rows.at(-1)!.full : 0, free = !group.apart && open >= Math.max(3, per * 0.35) ? open : 0
    const wide = !line && (group.leads ?? known.length >= per * 0.7) ? LEADER - 1 : 0
    const waits = !!group.apart && more && at === groups.length - 1
    let left = fills === 'bone' || waits ? 0 : Math.max(rest.length, group.count ?? 0), list = known
    const need = known.length + wide + thick + (left ? 1 : 0)
    if (waits) list = known.slice(0, Math.floor(known.length / per) * per)
    else if (more && at === groups.length - 1 && !left) {
      const whole = Math.floor(free + Math.floor((need - free) / per) * per - thick - wide)
      if (whole >= per - 2) list = known.slice(0, whole)
    } else {
      const some = rest.slice(0, Math.max(0, Math.floor(free + Math.max(0, Math.ceil((need - free) / per - 0.01)) * per - need)))
      list = [...known, ...some]; left -= some.length
    }
    // The covers of those behind the plate, and of others of the group where they are not enough.
    const covers = [...new Set([...rest.slice(list.length - known.length), ...rest].flatMap(({ cover }) => cover ?? []))]
    const slots: Slot[] = [
      ...(line ? [{ kind: 'line' as const, key: `${group.key} line`, ...line }] : []),
      ...list.map((work, i): Slot => ({ kind: 'work', key: work.key, work, ...(i || line || !group.name ? {} : { over: group.name }), ...(i || !wide ? {} : { weight: LEADER }) })),
      ...(left > 0 ? [{ kind: 'rest' as const, key: `${group.key} rest`, count: left, covers }] : [])
    ]
    let row = free ? rows.at(-1)! : null
    for (const slot of slots) {
      const units = slot.kind === 'line' ? thick : weightOf(slot)
      if (!row || row.full + units > per + 0.25) rows.push(row = { key: slot.key, slots: [], full: 0 })
      row.slots.push(slot); row.full += units
    }
    if (fills === 'bone' && group.rest?.length && row && row.full + 1 > per + 0.25) rows.push(row = { key: `${group.key} more`, slots: [], full: 0 })
    for (let i = 0; fills && row && row.full + 1 <= per + 0.25; i++, row.full++) row.slots.push({ kind: fills, key: `${group.key} ${fills} ${i}` })
  })
  return rows.map(({ key, slots }) => ({ key, slots }))
}

/** The shape of a wall that is on its way. */
export function boneRows(room: Room, count: number, { size = 'low', name }: { size?: StripSize; name?: string } = {}): WallRow[] {
  const per = perRow(room, size)
  return Array.from({ length: count }, (_, row) => ({
    key: `bones ${row}`,
    slots: Array.from({ length: row ? per : per - 1 }, (_, i): Slot => ({ kind: 'bone', key: `bone ${row} ${i}`, ...(row || i ? {} : { weight: LEADER, ...(name ? { over: name } : {}) }) }))
  }))
}
