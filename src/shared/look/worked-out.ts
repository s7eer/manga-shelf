/**
 * What a design of one's own looks like: every colour nobody touched is worked out from the others, and one that could not be
 * read on them is moved as little as needed. Pure.
 */
import { atLight, contrast, luminance, mix, readable, until } from './colour'
import { designOf, INK, type Design, type Ground } from './designs'
import type { Corners, Numbers, OwnDesign } from './own-design'
import { along, FOR_WORDS, groundsOf } from './palette'

/** A design ready to be put on, whether it is one of the eight or a person's own. */
export interface Worn extends Design {
  fresh?: string
  numbers?: Numbers
  corners?: Corners
  /** Round a page while reading; without it black. */
  around?: Ground
  /** The person's own one it comes from, and which of its colours had to be moved. */
  own?: OwnDesign
  moved?: readonly Moved[]
}
export type Moved = 'ground' | 'second' | 'cards' | 'words' | 'around'

/**
 * Between these two grounds neither light nor dark words can be read together with quieter ones, a red that is still red and a
 * green: a ground lies below the first or above the second. Plates stand a little closer to the words.
 */
const DARK_MOST = 0.045, LIGHT_LEAST = 0.5, PLATE_DARK_MOST = 0.066, PLATE_LIGHT_LEAST = 0.44
const fits = (light: boolean, plate = false) => (colour: string): boolean =>
  (light ? luminance(colour) >= (plate ? PLATE_LIGHT_LEAST : LIGHT_LEAST) : luminance(colour) <= (plate ? PLATE_DARK_MOST : DARK_MOST))
const onSide = (colour: string, light: boolean, plate = false): string => until(colour, light ? '#ffffff' : '#000000', fits(light, plate))

/** The side a colour lies on, or the one that is nearer. */
export function sideOf(colour: string): { colour: string; light: boolean } {
  for (let share = 0; share <= 1; share += 0.02) for (const light of [false, true]) {
    const tried = mix(colour, light ? '#ffffff' : '#000000', share)
    if (fits(light)(tried)) return { colour: tried, light }
  }
  return { colour: '#000000', light: false }
}

/** The second colour of a flow, on the side of the first one all along the way. */
const flowing = (from: string, to: string, light: boolean): string => until(onSide(to, light), from, (tried) => along([from, tried]).every(fits(light)))

/** A ground out of one colour, or of two, with the cards and the words somebody chose. */
export function groundOf(wanted: string, chosen: { second?: string; cards?: string; words?: string } = {}): { ground: Ground; moved: Moved[] } {
  const { colour: first, light } = sideOf(wanted), moved: Moved[] = first === wanted ? [] : ['ground']
  const second = chosen.second && flowing(first, chosen.second, light)
  if (second && second !== chosen.second) moved.push('second')
  const flow = second ? [first, second] as const : undefined, bg = second ? mix(first, second, 0.5) : first
  /** Where plates and lines are on the way to: the hue of the ground, lighter in the dark and darker on light. */
  const away = light ? atLight(bg, 0.3, 0.5) : atLight(bg, 0.65, 0.6), step = (from: string, share: number): string => onSide(mix(from, away, share), light, true)
  const cards = chosen.cards && onSide(chosen.cards, light, true)
  if (cards && cards !== chosen.cards) moved.push('cards')
  const surface = cards || (light ? (luminance(bg) > 0.95 ? mix(bg, away, 0.03) : mix(bg, '#ffffff', 0.6)) : step(bg, 0.085))
  const raised = cards ? step(cards, 0.09) : step(bg, light ? 0.095 : 0.155), edge = mix(cards || bg, away, light ? 0.24 : 0.25)
  const grounds = groundsOf({ bg, surface, raised, flow } as Ground), end = light ? '#000000' : '#ffffff'
  const text = readable(chosen.words ?? atLight(bg, light ? 0.07 : 0.965, light ? 0.25 : 0.9), grounds, FOR_WORDS, end)
  if (chosen.words && text !== chosen.words) moved.push('words')
  const quieter = (share: number, least: number): string => readable(mix(text, bg, share), grounds, least, text)
  const on = light ? surface : bg, press = until(mix(text, bg, 0.13), text, (tried) => contrast(tried, on) >= FOR_WORDS)
  return {
    moved,
    ground: {
      light, bg, surface, raised, edge, line: mix(bg, away, light ? 0.13 : 0.16), text, press, soft: quieter(0.18, FOR_WORDS), muted: quieter(0.34, FOR_WORDS), dim: quieter(0.53, 3),
      on, panel: light ? mix(bg, away, 0.05) : step(bg, 0.045), ...(flow ? { flow } : {})
    }
  }
}

/** An own design as it is put on. `colour` is that of its place, found already: Windows and the work that is read are not known here. */
export function wornOf(own: OwnDesign, colour?: string): Worn {
  const from = designOf(own.from) ?? INK
  // Nothing was touched: it is the very ground it was copied from.
  const same = own.ground === from.ground.bg && !own.second && !own.cards && !own.words
  const { ground, moved } = same ? { ground: from.ground, moved: [] } : groundOf(own.ground, own)
  const around = !own.around ? undefined : own.around === 'ground' ? { ground, moved: [] } : groundOf(own.around)
  return {
    id: own.id, name: own.name, ground, colour: colour ?? from.colour, own, moved: around?.moved.length ? [...moved, 'around'] : moved,
    ...(own.fresh ? { fresh: own.fresh } : {}), ...(own.numbers ? { numbers: own.numbers } : {}), ...(own.corners ? { corners: own.corners } : {}), ...(around ? { around: around.ground } : {})
  }
}

