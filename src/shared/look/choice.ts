/** What a person chose for the look of the app, and what comes of it with the Windows that is there now. Pure. */
import { isHex } from './colour'
import { designOf, INK, type Design } from './designs'
import { readOwns, type OwnDesign } from './own-design'
import { wornOf, type Worn } from './worked-out'

/** Where the one colour comes from: the design, Windows, the picture on Home, or the person (#rrggbb). */
export type ColourChoice = 'design' | 'windows' | 'work' | `#${string}`

export interface LookChoice {
  design: string
  /** Follow Windows, with one design while it is light and one while it is dark. */
  follow: boolean
  light: string
  dark: string
  colour: ColourChoice
  /** The last colour of the person's own, kept while another one is on. */
  own?: string
  /** Designs of the person's own (own-design.ts). */
  mine?: readonly OwnDesign[]
}
export const USUAL_LOOK: LookChoice = { design: INK.id, follow: false, light: 'white', dark: INK.id, colour: 'design' }

/** What Windows says: whether apps should be dark, whether one of its contrast themes is on, and its accent colour. */
export interface WindowsLook { dark: boolean; contrast: boolean; colour: string | null }
export interface LookState { choice: LookChoice; windows: WindowsLook }

const isColour = (value: unknown): value is ColourChoice => value === 'design' || value === 'windows' || value === 'work' || isHex(value)

/** Out of a file or from the window: whatever is not known is as at the first start. */
export function readLook(raw: unknown): LookChoice {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<keyof LookChoice, unknown>
  const mine = readOwns(value.mine)
  const known = (id: unknown, usual: string): string => designOf(id)?.id ?? mine.find((own) => own.id === id)?.id ?? usual
  return {
    design: known(value.design, USUAL_LOOK.design), follow: value.follow === true, light: known(value.light, USUAL_LOOK.light), dark: known(value.dark, USUAL_LOOK.dark),
    colour: isColour(value.colour) ? value.colour : USUAL_LOOK.colour, ...(isHex(value.own) ? { own: value.own } : {}), ...(mine.length ? { mine } : {})
  }
}

/** Which of the three places the design that is on stands in. */
export const placeNow = ({ follow }: LookChoice, windowsIsDark: boolean): 'design' | 'light' | 'dark' => (follow ? (windowsIsDark ? 'dark' : 'light') : 'design')
export const ownOf = ({ mine }: LookChoice, id: string): OwnDesign | undefined => mine?.find((own) => own.id === id)

/** Colours that are found and not chosen; null while there is none. `work` is that of the picture on Home. */
export interface Found { windows: string | null; work: string | null }

/** The design that is on now, with its one colour. Where a colour is to be found and there is none, the design keeps its own. */
export function lookOf(choice: LookChoice, windowsIsDark: boolean, found: Found): Worn {
  const id = choice[placeNow(choice, windowsIsDark)], own = ownOf(choice, id), design = designOf(own?.from ?? id) ?? INK
  const wanted = own ? own.place ?? 'design' : choice.colour, colour = colourOf(wanted, design, found)
  return own ? wornOf(own, colour) : { ...design, colour }
}
export function colourOf(wanted: ColourChoice, design: Design, { windows, work }: Found): string {
  if (wanted === 'design') return design.colour
  if (wanted === 'windows') return windows ?? design.colour
  return wanted === 'work' ? work ?? design.colour : wanted
}

/** Two choices of one person, here and out of a backup: what is on here stays, and the designs of both are kept as long as there is room. */
export function joinLooks(here: LookChoice, theirs: LookChoice): LookChoice {
  const mine = readOwns([...(here.mine ?? []), ...(theirs.mine ?? [])])
  return { ...here, ...(mine.length ? { mine } : {}) }
}
