import type { KeyboardEvent } from 'react'

const all = (selector: string, root: ParentNode = document): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)]
const leftOf = (element: Element): number => element.getBoundingClientRect().left

/** Left and right go from strip to strip, up and down to the one that stands nearest in the next row. */
export function moveAmongStrips(event: KeyboardEvent<HTMLElement>): void {
  const now = (event.target as Element).closest<HTMLElement>('.lean')
  if (!now || event.altKey || event.ctrlKey || event.metaKey) return
  const row = now.closest('.lean-row')!, beside = all('.lean', row), at = beside.indexOf(now)
  let next: HTMLElement | undefined
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = beside[at + (event.key === 'ArrowRight' ? 1 : -1)]
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const rows = all('.lean-row').filter((one) => one.querySelector('.lean')), x = leftOf(now)
    const other = rows[rows.indexOf(row as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]
    next = other && all('.lean', other).map((one) => ({ one, away: Math.abs(leftOf(one) - x) })).sort((a, b) => a.away - b.away)[0].one
  } else return
  if (!next) return
  event.preventDefault()
  next.focus()
}
