/** Light mode in the window: a mark on the root element, for the styles (styles/light.css) and for the code. */
import type { LightChoice, LightMode } from '../../../shared/light-mode'

const root = typeof document === 'undefined' ? null : document.documentElement

/** The app leaves out what is only beautiful, and does less ahead of time. */
export const isLight = (): boolean => root?.hasAttribute('data-light') ?? false

/** Before the first picture is drawn, so nothing changes on screen. */
export function startLight(): void {
  root?.toggleAttribute('data-light', window.mangaShelf?.startsLight?.() === true)
}

export async function chooseLight(choice: LightChoice): Promise<LightMode> {
  const mode = await window.mangaShelf.setLightMode(choice)
  root?.toggleAttribute('data-light', mode.on)
  return mode
}
