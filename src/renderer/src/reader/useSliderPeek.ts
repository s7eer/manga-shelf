import { useEffect, useState, type RefObject } from 'react'
import { placeOnTrack, valueOnTrack, type Track } from './page-grid'

/** A mouse that is only on its way to a button of the bar is over the slider for less than this. */
const STAY_MS = 60

/** What a slider would go to, and how far from its left edge that is. */
export interface Peek {
  value: number
  x: number
}

/** Where the slider would go: under the mouse, and while it is dragged. Null while nobody is there, and right after it went. */
export function useSliderPeek(input: RefObject<HTMLInputElement | null>, { min, max, step, rtl }: Omit<Track, 'width'>): Peek | null {
  const [peek, setPeek] = useState<Peek | null>(null)
  useEffect(() => {
    const element = input.current
    if (!element) return
    let timer = 0
    let shown = false
    let pressed = false
    let under = min
    /** It has just gone there: the page itself shows it now. */
    let gone: number | null = null
    const track = (): Track => ({ min, max, step, rtl, width: element.getBoundingClientRect().width })
    const show = (value: number): void => {
      shown = true
      const x = placeOnTrack(value, track())
      setPeek((old) => (old?.value === value && old.x === x ? old : { value, x }))
    }
    const hide = (): void => {
      window.clearTimeout(timer)
      timer = 0
      shown = false
      setPeek(null)
    }
    const onMove = (event: PointerEvent): void => {
      // While it is dragged the slider itself says where it is.
      if (pressed || event.pointerType === 'touch' || element.disabled) return
      under = valueOnTrack(event.clientX - element.getBoundingClientRect().left, track())
      if (under === gone) return
      gone = null
      if (shown) show(under)
      else timer ||= window.setTimeout(() => show(under), STAY_MS)
    }
    const onDown = (): void => { pressed = true; gone = null }
    const onInput = (): void => { if (pressed) show(element.valueAsNumber) }
    const onUp = (): void => {
      if (!pressed) return
      pressed = false
      gone = element.valueAsNumber
      hide()
    }
    const onLeave = (): void => { if (!pressed) { gone = null; hide() } }
    element.addEventListener('pointermove', onMove)
    element.addEventListener('pointerleave', onLeave)
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('input', onInput)
    // Let go of anywhere, or the window went away in the middle.
    for (const name of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(name, onUp)
    return () => {
      hide()
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerleave', onLeave)
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('input', onInput)
      for (const name of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(name, onUp)
    }
  }, [input, min, max, step, rtl])
  return peek
}
