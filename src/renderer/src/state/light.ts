/** Light mode in the window: a mark on the root element, for the styles (styles/light.css) and for the code. */
import type { LightChoice, LightMode } from '../../../shared/light-mode'

const root = typeof document === 'undefined' ? null : document.documentElement

/** The app leaves out what is only beautiful, and does less ahead of time. */
export const isLight = (): boolean => root?.hasAttribute('data-light') ?? false

/** Before the first picture is drawn, so nothing changes on screen. */
export function startLight(): void {
  const { mangaShelf } = window
  if (!mangaShelf) return
  root?.toggleAttribute('data-light', mangaShelf.startsLight())
  // On a slow start the PC had not been looked at to the end yet.
  void mangaShelf.getLightMode().then(({ on }) => root?.toggleAttribute('data-light', on)).catch(() => {})
}

export async function chooseLight(choice: LightChoice): Promise<LightMode> {
  const mode = await window.mangaShelf.setLightMode(choice)
  root?.toggleAttribute('data-light', mode.on)
  return mode
}
