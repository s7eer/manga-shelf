import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

export interface PageMenuItem {
  id: string
  label: string
  run(): void
}

interface Props {
  /** Where it was asked for, in the window. */
  at: { x: number; y: number }
  items: PageMenuItem[]
  onClose(): void
}

/** Kept this far from the edges of the window. */
const MARGIN = 8

/** What can be done with the page under the mouse: a right click, or the menu key. */
export function PageMenu({ at, items, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState(at)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const element = menu.current
    if (!element) return
    setPlace({
      x: Math.max(MARGIN, Math.min(at.x, window.innerWidth - element.offsetWidth - MARGIN)),
      y: Math.max(MARGIN, Math.min(at.y, window.innerHeight - element.offsetHeight - MARGIN))
    })
    const before = document.activeElement
    element.querySelector('button')?.focus({ preventScroll: true })
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }) }
  }, [at])

  useEffect(() => {
    const leave = (event: Event) => { if (!menu.current?.contains(event.target as Node)) close.current() }
    const shut = () => close.current()
    document.addEventListener('pointerdown', leave, true)
    document.addEventListener('wheel', leave, { capture: true, passive: true })
    window.addEventListener('blur', shut)
    window.addEventListener('resize', shut)
    return () => {
      document.removeEventListener('pointerdown', leave, true)
      document.removeEventListener('wheel', leave, true)
      window.removeEventListener('blur', shut)
      window.removeEventListener('resize', shut)
    }
  }, [])

  const onKeyDown = (event: KeyboardEvent) => {
    // The reader's own keys rest while the menu is open.
    event.stopPropagation()
    const buttons = [...(menu.current?.querySelectorAll('button') ?? [])]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const to = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 + buttons.length : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose() }
    else if (to !== null) { event.preventDefault(); buttons[to % buttons.length]?.focus() }
  }

  return (
    <div ref={menu} className="page-menu" role="menu" aria-label="This page" style={{ left: place.x, top: place.y }} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
      {items.map(({ id, label, run }) => (
        <button key={id} type="button" role="menuitem" tabIndex={-1} data-testid={`page-${id}`} onClick={() => { onClose(); run() }}>{label}</button>
      ))}
    </div>
  )
}
