import { useEffect, useRef, useState, type ReactNode } from 'react'
import { giveKeysBack } from './slider-keys'
import { usePercent, type Through } from './through'
import { useSliderPeek } from './useSliderPeek'

/** The slider counts in thousandths of the chapter. */
const WHOLE = 1000
const STEP = 5

/** The number beside the slider. */
export function StripPercent({ through, chapter }: { through: Through; chapter: string }) {
  return <>{usePercent(through)}<span aria-hidden="true">%</span><span className="sr-only"> percent of {chapter}</span></>
}

interface Props {
  through: Through
  onSeek(through: number): void
  /** What stands over the slider where it would go: so much of the chapter, and so far from its left edge. */
  card(through: number, x: number): ReactNode
}

/** The slider of a strip. Its pictures are of any length, so it counts how much has gone by and not pages. It goes there when it is let go. */
export function StripSlider({ through, onSeek, card }: Props) {
  const percent = usePercent(through)
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<number | null>(null)
  const seek = useRef(onSeek)
  seek.current = onSeek
  const peek = useSliderPeek(input, { min: 0, max: WHOLE, step: STEP, rtl: false })

  useEffect(() => {
    const element = input.current
    if (!element) return
    let dragging = false
    const follow = () => { if (!dragging) element.value = String(through.get() * WHOLE) }
    const onInput = () => { dragging = true; setDraft(Math.round(element.valueAsNumber / WHOLE * 100)) }
    // Native "change": once, when it is let go or a key was pressed.
    const onChange = () => { dragging = false; setDraft(null); seek.current(element.valueAsNumber / WHOLE) }
    follow()
    element.addEventListener('input', onInput)
    element.addEventListener('change', onChange)
    const stop = through.subscribe(follow)
    const keep = giveKeysBack(element)
    return () => {
      stop()
      keep()
      element.removeEventListener('input', onInput)
      element.removeEventListener('change', onChange)
    }
  }, [through])

  return (
    <div className="page-scrubber">
      {peek && card(peek.value / WHOLE, peek.x)}
      <div className="page-scrubber-track">
        <input ref={input} className="page-scrubber-input" type="range" min={0} max={WHOLE} step={STEP} defaultValue={0}
          aria-label="How far into the chapter" aria-valuetext={`${draft ?? percent} percent`} />
      </div>
    </div>
  )
}
