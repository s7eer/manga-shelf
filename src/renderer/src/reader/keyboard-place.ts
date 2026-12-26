/**
 * Where the keyboard was when a panel opened over the page: it goes back there when the panel is closed. A button of
 * the bars that was only pressed with the mouse does not get it, for the bars stay on the screen as long as one of
 * their buttons has it (reader.css), and nobody could read on without them.
 */
let before: HTMLElement | null = null

/** A panel is about to open. */
export function leaveKeyboard(): void {
  const at = document.activeElement
  const isPressed = !!at?.closest('.reader-chrome, .reader-bottom') && !at.matches(':focus-visible')
  before = at instanceof HTMLElement && at !== document.body && !isPressed ? at : null
}

/** It is closed. */
export function returnKeyboard(): void {
  const at = before
  before = null
  if (at?.isConnected) at.focus({ preventScroll: true })
}
