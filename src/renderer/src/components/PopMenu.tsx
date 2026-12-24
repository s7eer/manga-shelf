/**
 * A small menu, under the button that opened it or where the mouse was pressed. It is
 * the browser's own popover: it lies over everything, and a press elsewhere closes it.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  run(): void
  /** One of several, and whether it is the one that counts. */
  checked?: boolean
}

/** Where a menu opens: at a point, or below a button. */
export type MenuPlace = { x: number; y: number } | { below: DOMRect }

interface Props {
  label: string
  at: MenuPlace
  items: MenuItem[]
  /** A line under the choices. */
  note?: ReactNode
  onClose(): void
}

const EDGE = 8

export function PopMenu({ label, at, items, note, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const menu = box.current
    if (!menu) return
    const back = document.activeElement
    menu.showPopover()
    const { width, height } = menu.getBoundingClientRect()
    const [x, y, above] = 'below' in at ? [at.below.right - width, at.below.bottom + 4, at.below.top - 4] : [at.x, at.y, at.y]
    menu.style.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE))}px`
    menu.style.top = `${y + height + EDGE > window.innerHeight ? Math.max(EDGE, above - height) : y}px`
    ;(menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
    return () => { if (back instanceof HTMLElement && (document.activeElement === document.body || menu.contains(document.activeElement))) back.focus({ preventScroll: true }) }
  // It opens once, where it was asked for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The page under it moved: the menu would hang over something else.
  useEffect(() => {
    const leave = () => close.current()
    window.addEventListener('scroll', leave, { passive: true })
    window.addEventListener('resize', leave)
    return () => { window.removeEventListener('scroll', leave); window.removeEventListener('resize', leave) }
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])]
    const now = all.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: now + 1, ArrowUp: now - 1 + all.length, Home: 0, End: all.length - 1 }[event.key]
    // Escape closes the menu and not the page behind it.
    if (event.key === 'Escape' || event.key === 'Tab') onClose()
    else if (to === undefined) return
    else all[to % all.length]?.focus()
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div ref={box} className="pop-menu" popover="auto" role="menu" aria-label={label} data-testid="pop-menu" onKeyDown={onKeyDown}
      onToggle={(event) => { if (event.newState === 'closed') onClose() }}>
      {items.map((item) => (
        <button key={item.label} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} tabIndex={-1} onClick={() => { onClose(); item.run() }}>{item.label}</button>
      ))}
      {note && <p>{note}</p>}
    </div>
  )
}
