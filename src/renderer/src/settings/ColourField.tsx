/** A colour to pick or to type. What is picked is seen at once, and kept as soon as it rests. */
import { useEffect, useRef, useState } from 'react'
import { typedColour } from '../../../shared/look/colour'

/** A colour that is being looked for changes many times a second. */
const REST_MS = 350
export type Hex = `#${string}`

export function ColourField({ label, value, isOn, testId, onTry, onKeep }: {
  label: string
  /** The colour as it is on the screen, which can be a little beside the one that was asked for. */
  value: string
  isOn?: boolean
  testId: string
  onTry: (colour: Hex) => void
  onKeep: (colour: Hex) => void
}) {
  const [text, setText] = useState<string | null>(null)
  /** While somebody drags, the field is where their hand is. */
  const [picked, setPicked] = useState<string | null>(null)
  /** What was typed and taken already: leaving the field does not take it a second time. */
  const taken = useRef<string | null>(null)
  const timer = useRef(0), keep = useRef<(() => void) | null>(null), kept = useRef(onKeep)
  kept.current = onKeep
  // Whoever leaves the page at once has chosen as well.
  useEffect(() => () => { window.clearTimeout(timer.current); keep.current?.() }, [])
  const take = (typed: string): void => {
    const colour = typedColour(typed) as Hex | null
    if (!colour || colour === taken.current) return
    taken.current = colour
    onTry(colour)
    window.clearTimeout(timer.current)
    keep.current = () => { keep.current = null; setPicked(null); kept.current(colour) }
    timer.current = window.setTimeout(() => keep.current?.(), REST_MS)
  }
  /** Leaving the field: what it holds is kept before anything else is pressed. */
  const leave = (): void => {
    if (text !== null) take(text)
    window.clearTimeout(timer.current)
    keep.current?.()
    taken.current = null
    setText(null)
  }
  return (
    <span className={`field look-own${isOn ? ' is-on' : ''}`}>
      <input type="color" aria-label={`${label}, pick a colour`} value={picked ?? value} data-testid={`${testId}-pick`} onChange={(event) => { setText(null); setPicked(event.target.value); take(event.target.value) }} onBlur={leave} />
      <input type="text" aria-label={label} spellCheck={false} maxLength={7} value={text ?? value} data-testid={testId} aria-invalid={text !== null && !typedColour(text)}
        onChange={(event) => { setText(event.target.value); if (event.target.value.trim().replace(/^#/, '').length === 6) take(event.target.value) }}
        onKeyDown={(event) => { if (event.key === 'Enter') leave() }} onBlur={leave} />
    </span>
  )
}
