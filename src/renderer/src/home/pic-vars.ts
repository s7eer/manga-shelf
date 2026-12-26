/**
 * What the rules of a picture in styles/home.css (.pic) have to be told: the picture and the place to look at in it, and the
 * light its number needs. Whoever draws one asks here, Home and the calendar alike: a rule that wants something new
 * then gets it everywhere. Pure, no React.
 */
import { APART, DIGIT, inkOf, type Size } from './day-page'
import type { Side } from './framing'
import type { Look } from './looks'
import { lightFor, type Light, type NumberLight } from './number-light'

type Vars = Record<string, string | number>
/** What is known of a picture (key-art.ts). */
type Picture = Pick<Look, 'x' | 'y'> & { url: string; ratio: number }

export const artVars = (art: Picture | null): Vars => (art
  ? { '--art': `url("${art.url}")`, '--ar': art.ratio, '--fx': (art.x / 100).toFixed(3), '--fy': (art.y / 100).toFixed(3) }
  : { '--ar': 4.75, '--fx': 0.5, '--fy': 0.5 })

/** How the styles are told of the light in a number. */
export const layersOf = ({ raise, dodge, sink, burn }: NumberLight): Record<string, string> => ({ '--raise': raise, '--dodge': `${dodge}%`, '--sink': sink, '--burn': `${burn}%` })

/** The light a number needs over its own piece of the picture. Without it one looks through the number into nothing. */
export function lightVars(art: (Picture & Light) | null, no: string | null, { wide, high, size }: Pick<Size, 'wide' | 'high' | 'size'>, side: Side): Vars {
  if (!art || !no) return {}
  const digits = { count: no.length, wide: size * inkOf(no), high: size * DIGIT }
  return layersOf(lightFor(art, art.ratio, side, wide, high, digits.wide + APART, digits))
}
