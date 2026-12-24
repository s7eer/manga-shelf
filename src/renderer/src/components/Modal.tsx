import { useEffect, useRef, type ReactNode } from 'react'
import { ErrorBoundary } from './ErrorBoundary'

export function Modal({ open, onClose, labelledBy, id, children }: { open: boolean; onClose: () => void; labelledBy: string; id: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // Of itself the browser begins with the first thing that can be pressed, and that may be a link to another place.
      dialog.querySelector<HTMLElement>('[data-first-focus]')?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    // A nested dialog's close event also reaches parent handlers through React: only react to our own.
    <dialog ref={ref} id={id} className="app-dialog" aria-labelledby={labelledBy} onClose={(event) => { if (event.target === event.currentTarget) onClose() }}>
      {open && <ErrorBoundary>{children}</ErrorBoundary>}
    </dialog>
  )
}

export function DialogHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="dialog-head">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>&#215;</button>
    </div>
  )
}
