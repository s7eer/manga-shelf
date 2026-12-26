/** Cut, copy and paste where the right mouse button was pressed on a field or on marked text. What can be done there the main process says. */
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TextMenu as Told } from '../../../shared/text-menu'
import { hasBackend } from '../state/library'
import type { MenuItem } from './menu-item'
import { showNotice } from './Notices'
import { PopMenu, type MenuPlace } from './PopMenu'

type Field = HTMLInputElement | HTMLTextAreaElement
interface Open {
  told: Told
  at: MenuPlace
  /** Behind an open dialog nothing can be pressed: the menu goes into it. */
  home: Element
  field: Field | null
  marked: string
}

const isField = (one: Element | null): one is Field => one instanceof HTMLInputElement || one instanceof HTMLTextAreaElement

export function TextMenu() {
  const [open, setOpen] = useState<Open | null>(null)
  useEffect(() => {
    if (!hasBackend()) return
    return window.mangaShelf.onTextMenu((told) => {
      const { x, y } = told, now = document.activeElement
      const field = told.field && isField(now) ? now : null
      // Of a password nothing can be marked: Windows says so with `copy`.
      const marked = !told.copy ? '' : field ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0) : getSelection()?.toString() ?? ''
      setOpen({ told, at: { x, y }, home: (field ?? document.elementFromPoint(x, y))?.closest('dialog') ?? document.body, field, marked })
    })
  }, [])
  const close = useCallback(() => setOpen(null), [])
  if (!open) return null

  const { told, field, marked } = open
  const copy = (): Promise<void> => window.mangaShelf.copyText(marked)
  /** The menu has the focus while it is open; the field keeps what is marked in it and gets it back. */
  const inField = (work: () => void) => () => { field?.focus({ preventScroll: true }); work() }
  const items: MenuItem[] = [
    ...(field ? [{ testId: 'text-cut', label: 'Cut', disabled: !told.cut || !marked, run: inField(() => void copy().then(() => window.mangaShelf.deleteMarked())) }] : []),
    { testId: 'text-copy', label: 'Copy', disabled: !marked, run: () => void copy().then(() => { if (!field) showNotice('Copied.') }) },
    ...(field ? [
      { testId: 'text-paste', label: 'Paste', disabled: !told.paste, run: inField(() => window.mangaShelf.paste()) },
      { testId: 'text-all', label: 'Select all', disabled: !told.all || !field.value, run: inField(() => field.select()) }
    ] : [])
  ]
  return createPortal(<PopMenu label={field ? 'This field' : 'Marked text'} at={open.at} items={items} onClose={close} />, open.home)
}
