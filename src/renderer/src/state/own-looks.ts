/** Designs of a person's own: made, changed, taken back a step, deleted. Every change is seen at once (look.ts), and kept once it rests. */
import { showNotice } from '../components/Notices'
import { ownOf, placeNow } from '../../../shared/look/choice'
import { cleanName, copyOf, freeName, MOST_OWN, type OwnDesign } from '../../../shared/look/own-design'
import { designOf, INK } from '../../../shared/look/designs'
import { chooseLook, lookNow, tryLook } from './look'

/** How each design was before its last changes, while the window is open. */
const steps = new Map<string, OwnDesign[]>()
const MOST_STEPS = 60
/** How it was before what is only tried at the moment. */
let untried: OwnDesign | null = null

const mine = (): readonly OwnDesign[] => lookNow().choice.mine ?? []
const isFull = (): boolean => mine().length >= MOST_OWN
export const canUndo = (id: string): boolean => !!steps.get(id)?.length
const same = (one: OwnDesign, other: OwnDesign): boolean => JSON.stringify(Object.entries(one).sort()) === JSON.stringify(Object.entries(other).sort())
const newId = (): string => `own-${Array.from(crypto.getRandomValues(new Uint8Array(10)), (part) => (part % 36).toString(36)).join('')}`

/** A design with changes in it. `undefined` gives a part back to "Auto". */
type Change = Partial<Omit<OwnDesign, 'id' | 'from'>>
const changed = (own: OwnDesign, change: Change): OwnDesign => Object.fromEntries(Object.entries({ ...own, ...change }).filter(([, value]) => value !== undefined)) as unknown as OwnDesign
const withOwn = (own: OwnDesign): { mine: OwnDesign[] } => ({ mine: mine().map((one) => (one.id === own.id ? own : one)) })

/** While somebody drags through colours: seen, and one step together. */
export function tryOwn(id: string, change: Change): void {
  const own = ownOf(lookNow().choice, id)
  if (!own) return
  if (untried?.id !== id) untried = own
  tryLook(withOwn(changed(own, change)))
}
export async function changeOwn(id: string, change: Change): Promise<void> {
  const own = ownOf(lookNow().choice, id)
  if (!own) return
  const before = untried?.id === id ? untried : own, after = changed(own, change)
  untried = null
  if (!same(before, after)) steps.set(id, [...(steps.get(id) ?? []), before].slice(-MOST_STEPS))
  await chooseLook(withOwn(after))
}
export async function undoOwn(id: string): Promise<void> {
  const last = steps.get(id)?.pop()
  untried = null
  if (last) await chooseLook(withOwn(last))
}
/** As it was made: only its name stays. */
export const resetOwn = (own: OwnDesign): Promise<void> => {
  const { ground } = copyOf(designOf(own.from) ?? INK, own.id, [])
  return changeOwn(own.id, { ground, second: undefined, cards: undefined, words: undefined, place: undefined, fresh: undefined, numbers: undefined, corners: undefined, around: undefined })
}
export const isReset = ({ id: _id, name: _name, from, ...parts }: OwnDesign): boolean => Object.keys(parts).length === 1 && parts.ground === (designOf(from) ?? INK).ground.bg

/** It stands behind the others and is put on. */
async function add(own: OwnDesign): Promise<void> {
  const { choice, windows } = lookNow()
  await chooseLook({ mine: [...mine(), own], [placeNow(choice, windows.dark)]: own.id })
}
/** A copy of the design that is on, with the colour somebody gave it. */
export async function makeMine(): Promise<void> {
  const { choice, worn } = lookNow(), design = designOf(worn.id)
  if (!design || isFull()) return
  await add({ ...copyOf(design, newId(), mine()), ...(choice.colour === 'design' ? {} : { place: choice.colour }) })
}
export const FULL = `You can have up to ${MOST_OWN} designs.`
/** The design somebody copied. Gives back what to say when there is none. */
export async function pasteOwn(): Promise<string> {
  if (isFull()) return FULL
  const own = await window.mangaShelf.pasteLook()
  if (!own) return 'What you copied is not a design.'
  await add({ ...own, id: newId(), name: freeName(own.name, mine()) })
  return ''
}

export const renameOwn = (own: OwnDesign, name: string): Promise<void> => (cleanName(name) && cleanName(name) !== own.name ? changeOwn(own.id, { name: cleanName(name) }) : Promise.resolve())

export async function deleteOwn(own: OwnDesign): Promise<void> {
  const { choice } = lookNow(), at = mine().findIndex(({ id }) => id === own.id)
  const places = (['design', 'light', 'dark'] as const).filter((place) => choice[place] === own.id)
  const put = (id: string) => Object.fromEntries(places.map((place) => [place, id]))
  await chooseLook({ mine: mine().filter(({ id }) => id !== own.id), ...put(own.from) })
  showNotice(`“${own.name}” was removed.`, [{ label: 'Undo', run: () => { void chooseLook({ mine: [...mine().slice(0, at), own, ...mine().slice(at)], ...put(own.id) }) } }])
}
