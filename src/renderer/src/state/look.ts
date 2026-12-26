/** The design and the colour of the app in the window: a stylesheet with their values lies over styles/system.css. */
import { useSyncExternalStore } from 'react'
import { lookOf, readLook, USUAL_LOOK, type Found, type LookChoice, type LookState } from '../../../shared/look/choice'
import { isHex } from '../../../shared/look/colour'
import { paletteAround, paletteOf, paletteOnPaper } from '../../../shared/look/palette'
import type { Worn } from '../../../shared/look/worked-out'

/** The colour of the picture on Home, kept for the next start: that begins before the picture is known. */
const KEY = 'manga-shelf:work-colour'
export interface Look extends LookState { worn: Worn; found: Found }

const root = typeof document === 'undefined' ? null : document.documentElement
/** The colours of a contrast theme come first: then no design is put on, and styles/contrast.css has the word. */
const forced = typeof window === 'undefined' || !window.matchMedia ? null : window.matchMedia('(forced-colors: active)')
const listeners = new Set<() => void>()

const lastWork = (): string | null => { try { const kept = localStorage.getItem(KEY); return isHex(kept) ? kept : null } catch { return null } }
const worked = (state: LookState, work: string | null): Look => {
  const found = { windows: state.windows.colour, work }
  return { ...state, found, worn: lookOf(state.choice, state.windows.dark, found) }
}
let now: Look = worked({ choice: USUAL_LOOK, windows: { dark: true, contrast: false, colour: null } }, null)

let sheet: CSSStyleSheet | null = null
const rule = (selector: string, values: Record<string, string>): string => `${selector} { ${Object.entries(values).map(([name, value]) => `${name}: ${value}`).join('; ')} }`
function wear({ worn }: Look): void {
  if (!root) return
  if (!sheet) document.adoptedStyleSheets.push(sheet = new CSSStyleSheet())
  sheet.replaceSync(forced?.matches ? '' : [
    rule(':root', paletteOf(worn)), rule('.reader-viewport:not(.novel-viewport)', { ...paletteAround(worn), 'color-scheme': worn.around?.light ? 'light' : 'dark' }), rule('.novel-viewport', paletteOnPaper(worn))
  ].join('\n'))
  const { ground, numbers } = worn, on = (yes: unknown): boolean => !!yes && !forced?.matches
  root.dataset.look = worn.id
  root.dataset.ground = on(ground.light) ? 'light' : 'dark'
  root.toggleAttribute('data-flow', on(ground.flow))
  if (on(numbers)) root.dataset.numbers = numbers; else delete root.dataset.numbers
}
function put(state: LookState, work = now.found.work): void {
  now = worked(state, work)
  wear(now)
  for (const listener of listeners) listener()
}

/** Before the first picture is drawn, so nothing changes on screen. */
export function startLook(): void {
  put(window.mangaShelf?.lookNow() ?? now, lastWork())
  // What is only tried, or on its way to be kept, is newer than what comes back.
  window.mangaShelf?.onLookChange((state) => put(isAhead ? { ...state, choice: now.choice } : state))
  forced?.addEventListener('change', () => put(now))
}

/** The window shows something that is not kept yet. */
let isAhead = false
/** Counts the changes: an answer to an older one says nothing any more. */
let turn = 0

export const lookNow = (): Look => now

/** Only seen, and not kept: while somebody is still looking for a colour. */
export function tryLook(change: Partial<LookChoice>): void {
  turn++
  isAhead = !!window.mangaShelf
  put({ ...now, choice: readLook({ ...now.choice, ...change }) })
}

/** Put on at once; it is kept while it is already seen. */
export async function chooseLook(change: Partial<LookChoice>, before = now): Promise<void> {
  tryLook(change)
  if (!window.mangaShelf) return
  const own = turn
  try {
    const state = await window.mangaShelf.setLook(now.choice)
    if (own !== turn) return
    isAhead = false
    put(state)
  } catch (error) {
    if (own === turn) { isAhead = false; put(before) }
    throw error
  }
}

/** Home knows its picture. Null: it is one without colours. */
export function tellWorkColour(colour: string | null): void {
  if (colour === now.found.work) return
  try { if (colour) localStorage.setItem(KEY, colour); else localStorage.removeItem(KEY) } catch { /* only for this time */ }
  put(now, colour)
}

export const useLook = (): Look => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => now)
