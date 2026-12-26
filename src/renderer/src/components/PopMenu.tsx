/**
 * A small menu, under the button that opened it or where the mouse was pressed. It is
 * the browser's own popover: it lies over everything, and a press elsewhere closes it.
 */
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { MenuItem } from './menu-item'

/** Where a menu opens: at a point, or below a button. */
export type MenuPlace = { x: number; y: number } | { below: DOMRect }

interface Props {
  label: string
  /** The same object for as long as it stays there: another one opens it anew. */
  at: MenuPlace
  items: MenuItem[]
  /** A quiet line under the choices. */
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
    if (!menu.matches(':popover-open')) menu.showPopover()
    const { width, height } = menu.getBoundingClientRect()
    const fits = (x: number): boolean => x + width + EDGE <= window.innerWidth
    const [x, y, above] = 'below' in at
      ? [fits(at.below.left) ? at.below.left : at.below.right - width, at.below.bottom + 4, at.below.top - 4]
      : [fits(at.x) ? at.x : at.x - width, at.y, at.y]
    menu.style.left = `${Math.max(EDGE, x)}px`
    menu.style.top = `${y + height + EDGE > window.innerHeight ? Math.max(EDGE, above - height) : y}px`
    ;(menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector<HTMLElement>('button:enabled'))?.focus({ preventScroll: true })
    return () => { if (back instanceof HTMLElement && (document.activeElement === document.body || menu.contains(document.activeElement))) back.focus({ preventScroll: true }) }
  }, [at])

  // The page under it moves: the menu would hang over something else. A wheel also moves what scrolls by itself, such as a strip.
  useEffect(() => {
    const leave = () => close.current(), from = window.scrollY
    // The event of a scroll that was over before the menu came can still arrive.
    const scrolled = () => { if (Math.abs(window.scrollY - from) > 1) leave() }
    const wheel = (event: Event) => { if (!box.current?.contains(event.target as Node)) leave() }
    window.addEventListener('scroll', scrolled, { passive: true })
    window.addEventListener('wheel', wheel, { capture: true, passive: true })
    window.addEventListener('resize', leave)
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('scroll', scrolled)
      window.removeEventListener('wheel', wheel, true)
      window.removeEventListener('resize', leave)
      window.removeEventListener('blur', leave)
    }
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    // The page behind rests while the menu is open: Escape closes the menu and not the reader, Space presses and does not read on.
    event.stopPropagation()
    const all = [...(box.current?.querySelectorAll<HTMLElement>('button:enabled') ?? [])]
    const now = all.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: now + 1, ArrowUp: now - 1 + all.length, Home: 0, End: all.length - 1 }[event.key]
    if (event.key === 'Escape' || event.key === 'Tab') onClose()
    else if (to === undefined) return
    else all[to % all.length]?.focus()
    event.preventDefault()
  }

  return (
    <div ref={box} className="pop-menu" popover="auto" role="menu" aria-label={label} data-testid="pop-menu" onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}
      onToggle={(event) => { if (event.newState === 'closed') onClose() }}>
      {items.map((item) => (
        <button key={item.label} type="button" disabled={item.disabled} role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} tabIndex={-1}
          className={[item.danger && 'is-danger', item.apart && 'is-apart'].filter(Boolean).join(' ') || undefined} data-testid={item.testId} onClick={() => { onClose(); item.run() }}>{item.label}</button>
      ))}
      {note && <p>{note}</p>}
    </div>
  )
}
