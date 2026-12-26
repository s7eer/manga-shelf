/**
 * Every colour of the app that follows a design, worked out from its ground and one colour. A colour a person chooses can be
 * yellow, white, black or grey: it is changed as little as needed, so that a mark stands out from its ground by 3 : 1 and
 * words by 4.5 : 1. The names are those of styles/system.css. Pure.
 */
import { contrast, mix, readable, until } from './colour'
import { DESIGNS, INK, type Design, type Ground } from './designs'
import type { Corners, Numbers } from './own-design'

export const FOR_MARKS = 3, FOR_WORDS = 4.5
const WHITE = '#ffffff', BLACK = '#000000', DARK = '#0a0b0d'
export type Palette = Record<`--${string}`, string>

const SAMPLES = [0.25, 0.5, 0.75]
/** What lies between two colours that flow into each other: the darkest and the lightest of it count for whatever stands on it. */
export const along = ([from, to]: readonly [string, string]): string[] => [from, ...SAMPLES.map((share) => mix(from, to, share)), to]
/** Every colour words of the page can stand on. */
export const groundsOf = ({ bg, surface, raised, flow }: Ground): string[] => [bg, surface, raised, ...(flow ? along(flow) : [])]

/** The colour as a mark, as a plate with words on it, as words, and two shades: a line around something, and a ground of its own. */
interface Shades { mark: string; plate: string; on: string; words: string; edge: string; deep: string }

export function shadesOf(colour: string, ground: Ground): Shades {
  const grounds = groundsOf(ground), end = ground.light ? BLACK : WHITE
  const mark = readable(colour, grounds, FOR_MARKS, end)
  // White words as long as they can be read as a sign; a colour as light as yellow takes dark ones.
  const on = contrast(mark, WHITE) >= FOR_MARKS ? WHITE : DARK
  const plate = readable(mark, [on], FOR_WORDS, on === WHITE ? BLACK : WHITE)
  const deep = mix(mark, ground.bg, ground.light ? 0.86 : 0.78)
  return {
    mark, plate, on, deep,
    words: readable(mark, [...grounds, deep], FOR_WORDS, end, ground.light ? 0.1 : 0.38),
    edge: ground.light ? mix(mark, ground.bg, 0.4) : until(mark, BLACK, () => true, 0.34)
  }
}

/** What went wrong is red in every design, whatever colour somebody chose. */
const RED = '#ee4248', RED_ON_LIGHT = '#cf2831'
const redOf = (ground: Ground): string => readable(ground.light ? RED_ON_LIGHT : RED, ground.flow ? groundsOf(ground) : [ground.bg, ground.surface], FOR_WORDS, ground.light ? BLACK : WHITE)

const accentVars = (colour: string, ground: Ground): Palette => {
  const { mark, plate, on, words, edge, deep } = shadesOf(colour, ground)
  return { '--accent': mark, '--accent-plate': plate, '--on-accent': on, '--accent-soft': words, '--accent-edge': edge, '--accent-deep': deep }
}

/** New and ready, and what waits for somebody, as they can be read here. */
const LEAF = '#7fd1a0', LEAF_ON_LIGHT = '#19703f', GOLD = '#e0b777', GOLD_ON_LIGHT = '#815300'

/** The colours of one ground. */
function coloursOf({ ground, colour, fresh }: Pick<Design, 'ground' | 'colour'> & { fresh?: string }): Palette {
  const { light } = ground, red = redOf(ground), reds = shadesOf(red, ground), end = light ? BLACK : WHITE
  const words = (wanted: string): string => readable(wanted, groundsOf(ground), FOR_WORDS, end)
  return {
    '--bg': ground.bg, '--flow': flowOf(ground), '--surface': ground.surface, '--raised': ground.raised, '--edge': ground.edge, '--line': ground.line,
    '--text': ground.text, '--text-press': ground.press, '--soft': ground.soft, '--muted': ground.muted, '--dim': ground.dim, '--on-light': ground.on,
    '--edge-strong': mix(ground.edge, ground.text, 0.08), '--blank': mix(ground.edge, ground.text, 0.025), '--panel': ground.panel, '--sheet': light ? ground.surface : `${ground.surface}fa`,   // black letters of a page would show through a white one
    ...accentVars(colour, ground),
    '--red': red, '--red-soft': reds.words, '--rose': reds.edge, '--maroon': reds.deep,
    '--leaf': words(fresh ?? (light ? LEAF_ON_LIGHT : LEAF)), '--gold': words(light ? GOLD_ON_LIGHT : GOLD),
    '--backdrop': light ? `${ground.text}73` : '#000000b8',
    ...(light ? ON_LIGHT : ON_DARK)
  }
}

/** The lean of the app is 9.6 degrees: what is on the way from one colour to the other stands like its strips. */
export const flowOf = ({ flow }: Ground): string => (flow ? `linear-gradient(99.6deg, ${flow[0]}, ${flow[1]})` : 'none')

const CORNERS: Record<Corners | 'usual', readonly [press: string, hold: string, frame: string]> = { sharp: ['0px', '0px', '0px'], usual: ['4px', '8px', '12px'], round: ['12px', '18px', '24px'] }

export interface Wanted extends Pick<Design, 'ground' | 'colour'> { fresh?: string; numbers?: Numbers; corners?: Corners; around?: Ground }

/** Every value of the app that a design sets. */
export function paletteOf(design: Wanted): Palette {
  const colours = coloursOf(design), { ground, numbers, around } = design, [press, hold, frame] = CORNERS[design.corners ?? 'usual']
  const end = ground.flow?.[1] ?? ground.bg
  return {
    ...colours,
    '--bg-end': end, '--bg-behind': ground.light ? mix(end, ground.text, 0.45) : mix(end, BLACK, 0.72),
    '--number': colours[numbers === 'words' ? '--text' : numbers === 'place' ? '--accent' : '--accent-soft'], '--number-veil': veilOf(ground),
    '--r-press': press, '--r-hold': hold, '--r-frame': frame,
    '--around': around?.bg ?? BLACK, '--around-flow': around ? flowOf(around) : 'none'
  }
}
/** The same for what lies round a page that is read: on black in every design, unless somebody chose another ground for it. */
export const paletteAround = ({ around, colour, fresh }: Wanted): Palette => coloursOf({ ground: around ?? INK.ground, colour, ...(around && fresh ? { fresh } : {}) })
/** A novel has papers of its own, and only the chosen colour comes along. */
export const paletteOnPaper = ({ colour }: Wanted): Palette => accentVars(colour, INK.ground)

/** Light and shade. */
const ON_DARK: Palette = { '--wash': '#ffffff0d', '--wash-strong': '#ffffff1a', '--shade': '#00000080', '--shadow': '#000000b8' }
const ON_LIGHT: Palette = { '--wash': '#0000000d', '--wash-strong': '#0000001a', '--shade': '#1b171238', '--shadow': '#1b171247' }

/** What a number that is cut out of a picture is at least, as a grey: home/number-light.ts makes it so light for a black page, and so dark for a white one. */
export const NUMBER_ON_DARK = 0.34, NUMBER_ON_LIGHT = 0.5
const grey = (part: number): string => mix(BLACK, WHITE, part)
/**
 * On a ground that is no longer nearly black or nearly white this is not enough. One more layer lies over every picture then,
 * so that its number stands out by 3 : 1 (laid over with `screen` on dark, with `multiply` on light).
 */
function veilOf(ground: Ground): string {
  if (DESIGNS.some((design) => design.ground === ground)) return ground.light ? WHITE : BLACK
  const places = ground.flow ? along(ground.flow) : [ground.bg], least = (part: number): boolean => places.every((place) => contrast(grey(part), place) >= FOR_MARKS + 0.05)
  if (ground.light) { let part = NUMBER_ON_LIGHT; while (part > 0 && !least(part)) part -= 0.01; return grey(part / NUMBER_ON_LIGHT) }
  let part = NUMBER_ON_DARK; while (part < 1 && !least(part)) part += 0.01
  return grey(1 - (1 - part) / (1 - NUMBER_ON_DARK))
}
