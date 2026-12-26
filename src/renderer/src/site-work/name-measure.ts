/** How wide the name of a work is drawn at the head of its page, in parts of the size of its letters. */
import { useEffect, useState } from 'react'
import { isPlain, widthOf } from '../home/day-page'
import '../home/letters'
import { isRtlName } from './name-lines'

/** Letters the display face has. All others come from another face, in its heavy cut, and are measured in that. */
const IN_FACE = /^[ -\u00ff\u2010-\u2026]*$/
let pen: CanvasRenderingContext2D | null = null
export function measureName(text: string): number {
  const rtl = isRtlName(text)
  if (!rtl && IN_FACE.test(text)) return widthOf(text)
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = `700 100px ${rtl ? "'Schibsted Grotesk'" : "'Dela Gothic One'"}, 'Readex Pro', system-ui, sans-serif`
  return pen.measureText(text).width / 100
}

/** Letters are only measured rightly once they are here: another number then, and the name is laid out again. */
export function useLetters(name: string): number {
  const [lettered, setLettered] = useState(0)
  useEffect(() => {
    if (isPlain(name)) return
    let gone = false
    void document.fonts.load(isRtlName(name) ? "700 100px 'Readex Pro'" : "400 100px 'Dela Gothic One'", name).then(() => { if (!gone) setLettered((turn) => turn + 1) }, () => {})
    return () => { gone = true }
  }, [name])
  return lettered
}
