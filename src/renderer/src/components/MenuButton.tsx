/** A button with a small menu under it. Pressed again, it closes the menu. */
import { useState, type ReactNode } from 'react'
import type { MenuItem } from './menu-item'
import { PopMenu, type MenuPlace } from './PopMenu'

interface Props {
  /** What stands on the button. */
  children: ReactNode
  /** What the menu is about, for a screen reader. */
  label: string
  items: MenuItem[]
  /** A quiet line under the choices. */
  note?: ReactNode
  id?: string
  testId?: string
  focusKey?: string
  small?: boolean
  /** What the button does, where its words do not say it. */
  says?: string
}

export function MenuButton({ children, label, items, note, id, testId, focusKey, small, says }: Props) {
  const [at, setAt] = useState<MenuPlace | null>(null)
  return (
    <>
      <button
        type="button" className={`reader-control has-menu${small ? ' small' : ''}`} id={id} data-testid={testId} data-focus-key={focusKey}
        aria-haspopup="menu" aria-expanded={at !== null} aria-label={says}
        onClick={(event) => { const below = event.currentTarget.getBoundingClientRect(); setAt((open) => (open ? null : { below })) }}
      >{children}</button>
      {at && <PopMenu label={label} at={at} items={items} note={note} onClose={() => setAt(null)} />}
    </>
  )
}
