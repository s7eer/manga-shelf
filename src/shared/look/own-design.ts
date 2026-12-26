/**
 * A design of a person's own: what they chose in it, and nothing of what follows from that (worked-out.ts). It comes out of the
 * settings, out of a backup, or as a line of text from somebody else, so every part of it is looked at. Pure.
 */
import { isHex } from './colour'
import { DESIGNS, designOf, INK, type Design } from './designs'

export type Numbers = 'words' | 'place'
export type Corners = 'sharp' | 'round'
export type PlaceColour = 'windows' | 'work' | `#${string}`
export type Around = 'ground' | `#${string}`

/** Whatever is missing is worked out from the others. */
export interface OwnDesign {
  id: string
  name: string
  /** The design it is a copy of. */
  from: string
  ground: string
  /** Flows into the ground. */
  second?: string
  cards?: string
  words?: string
  place?: PlaceColour
  fresh?: string
  /** Large numbers; else one looks through them into a picture. */
  numbers?: Numbers
  corners?: Corners
  /** Round a page while reading; else black. */
  around?: Around
}
export type OwnPart = Exclude<keyof OwnDesign, 'id' | 'name' | 'from'>

export const MOST_OWN = 12, LONGEST_NAME = 24
const isId = (value: unknown): value is string => typeof value === 'string' && /^own-[a-z0-9]{4,16}$/.test(value)
/** One line of plain letters: no signs that steer the direction of others or cannot be seen. */
export const cleanName = (value: unknown): string => (typeof value === 'string' ? [...value.slice(0, 400).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, LONGEST_NAME).join('').trim() : '')

const one = <T extends string>(...words: T[]) => (value: unknown): value is T => words.includes(value as T)
const isPart: Record<OwnPart, (value: unknown) => boolean> = {
  ground: isHex, second: isHex, cards: isHex, words: isHex, fresh: isHex,
  place: (value) => isHex(value) || one('windows', 'work')(value), numbers: one('words', 'place'), corners: one('sharp', 'round'), around: (value) => isHex(value) || value === 'ground'
}
const PARTS = Object.keys(isPart) as OwnPart[]
/** What of a design is known here and holds what it may. */
const partsOf = (value: Record<string, unknown>): Partial<OwnDesign> => Object.fromEntries(PARTS.filter((part) => isPart[part](value[part])).map((part) => [part, value[part]]))

export function readOwn(raw: unknown): OwnDesign | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  if (!isId(value.id)) return null
  const from = designOf(value.from) ?? INK
  return { ground: from.ground.bg, ...partsOf(value), id: value.id, name: cleanName(value.name) || `My ${from.name}`, from: from.id }
}
export function readOwns(raw: unknown): OwnDesign[] {
  const seen = new Set<string>()
  return (Array.isArray(raw) ? raw.slice(0, 200) : []).flatMap((entry) => { const own = readOwn(entry); return own && !seen.has(own.id) && seen.add(own.id) ? [own] : [] }).slice(0, MOST_OWN)
}

/** A name nobody has yet. */
export function freeName(wanted: string, owns: readonly OwnDesign[]): string {
  const taken = new Set([...DESIGNS, ...owns].map(({ name }) => name.toLowerCase()))
  for (let number = 1; ; number++) {
    const end = number > 1 ? ` ${number}` : '', name = cleanName([...wanted].slice(0, LONGEST_NAME - end.length).join('')) + end
    if (!taken.has(name.toLowerCase())) return name
  }
}
/** A copy that belongs to the person. As long as nothing is touched it looks like the one it is made from. */
export const copyOf = (design: Design, id: string, owns: readonly OwnDesign[]): OwnDesign => ({ id, name: freeName(`My ${design.name}`, owns), from: design.id, ground: design.ground.bg })

/* ---------- As one line of text ---------- */
const HEAD = 'manga-shelf-design', LONGEST_LINE = 600
export const lineOf = (own: OwnDesign): string =>
  [HEAD, `name=${encodeURIComponent(own.name)}`, `from=${own.from}`, ...PARTS.flatMap((part) => (own[part] ? [`${part}=${own[part]!.replace('#', '')}`] : []))].join(' ')

/** What such a line says. Null for everything else: a word that is not known, a colour that is none, the same twice, or too much of it. */
export function fromLine(text: unknown, id: string): OwnDesign | null {
  if (typeof text !== 'string' || text.length > LONGEST_LINE) return null
  const [head, ...pairs] = text.trim().split(/\s+/)
  if (head !== HEAD || !pairs.length) return null
  const value: Record<string, string> = {}
  for (const pair of pairs) {
    const [, name, said] = /^([a-z]+)=([^=]+)$/.exec(pair) ?? []
    if (!name || Object.hasOwn(value, name) || !['name', 'from', ...PARTS].includes(name)) return null
    value[name] = /^[0-9a-f]{6}$/i.test(said) && name !== 'name' ? `#${said.toLowerCase()}` : said
  }
  try { value.name = decodeURIComponent(value.name ?? '') } catch { return null }
  if (!value.ground || !designOf(value.from) || !cleanName(value.name)) return null
  if (PARTS.some((part) => Object.hasOwn(value, part) && !isPart[part](value[part]))) return null
  return readOwn({ ...value, id })
}
