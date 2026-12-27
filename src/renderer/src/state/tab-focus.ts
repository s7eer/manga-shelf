/**
 * What was reached with the Tab key. A press of the mouse gives a button the focus as well, and whoever reads with
 * the mouse wants neither a ring round the page nor a window that moves.
 */
let reached: Element | null = null

export const isTabbedTo = (element: Element | null): element is HTMLElement => element !== null && element === reached

/** The focus goes on from there to something else. */
export function goOnWithTab(element: HTMLElement | null): void {
  reached = element
  element?.focus({ preventScroll: true })
}

/** Brings a control wholly into the window. One that is larger than the window stays as it is. */
function bringIn(element: HTMLElement): void {
  const { top, bottom, left, right, width, height } = element.getBoundingClientRect()
  if (height > window.innerHeight || width > window.innerWidth) return
  if (top < 0 || left < 0 || bottom > window.innerHeight || right > window.innerWidth) element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** Watches the window for Tab. What it reaches comes wholly into sight: the browser is content with a part of it. */
export function watchTab(): () => void {
  let isTab = false
  const onKey = (event: KeyboardEvent): void => { isTab = event.key === 'Tab' }
  const onPress = (): void => { isTab = false }
  const onFocus = ({ target }: FocusEvent): void => {
    if (!(target instanceof HTMLElement) || target === reached) return
    reached = isTab ? target : null
    if (isTab) window.setTimeout(() => { if (document.activeElement === target) bringIn(target) })
  }
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('pointerdown', onPress, true)
  document.addEventListener('focusin', onFocus)
  return () => {
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('pointerdown', onPress, true)
    document.removeEventListener('focusin', onFocus)
  }
}
