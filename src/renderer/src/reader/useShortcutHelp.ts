import { useCallback, useRef, useState } from 'react'

/**
 * Open/close state of the reader's keyboard-shortcut sheet, and where focus
 * returns when it closes: the toolbar's "?" button when it is visible, else
 * whatever had focus when the sheet opened (the toolbar is hidden in fullscreen).
 */
export function useShortcutHelp() {
  const [helpOpen, setHelpOpen] = useState(false)
  const helpButtonRef = useRef<HTMLButtonElement>(null)
  const helpFocus = useRef<HTMLElement | null>(null)

  const openHelp = useCallback(() => {
    const active = document.activeElement
    helpFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
    setHelpOpen(true)
  }, [])
  const hideHelp = useCallback(() => setHelpOpen(false), [])
  const restoreHelpFocus = useCallback(() => {
    const button = helpButtonRef.current
    const visibleButton = button && button.getClientRects().length ? button : null
    const previous = helpFocus.current?.isConnected ? helpFocus.current : null
    helpFocus.current = null
    const target = visibleButton ?? previous ?? button
    // The browser restores focus to the pre-dialog element after the close event;
    // wait one task so our explicit target wins.
    window.setTimeout(() => { if (target?.isConnected) target.focus() }, 0)
  }, [])

  return { helpOpen, helpButtonRef, openHelp, hideHelp, restoreHelpFocus }
}
