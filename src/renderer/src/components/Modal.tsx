import { useEffect, useRef, type ReactNode } from 'react'
import { ErrorBoundary } from './ErrorBoundary'

/** `busy`: nobody can close it now, with Escape either. */
export function Modal({ open, onClose, labelledBy, id, busy, children }: { open: boolean; onClose: () => void; labelledBy: string; id: string; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // Of itself the browser begins with the first thing that can be pressed, and that may be a link to another place.
      // In a low window the button may stand below: a dialog opens at its beginning all the same.
      dialog.querySelector<HTMLElement>('[data-first-focus]')?.focus({ preventScroll: true })
    }
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    // A nested dialog's close event also reaches parent handlers through React: only react to our own.
    <dialog ref={ref} id={id} className="app-dialog" aria-labelledby={labelledBy} closedby={busy ? 'none' : undefined} onClose={(event) => { if (event.target === event.currentTarget) onClose() }}>
      {open && <ErrorBoundary>{children}</ErrorBoundary>}
    </dialog>
  )
}

export function DialogHead({ id, title, onClose, busy }: { id: string; title: string; onClose: () => void; busy?: boolean }) {
  return (
    <div className="dialog-head">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close" disabled={busy} onClick={onClose}>&#215;</button>
    </div>
  )
}
