/** A number cut out of the black: one looks through it into the picture of what it belongs to. Grey while there is none. */
import { memo, useMemo } from 'react'
import { widthOf } from '../home/day-page'
import '../home/letters'
import { cssVars } from '../components/common'
import { LINE, lightOver } from './cut-number'
import { usePicture } from './look-once'
import { pictureBehind, type Box } from './strip-picture'

interface Props {
  text: string
  /** The size of its digits, px. */
  size: number
  /** The address of the picture, or null. */
  src: string | null
  /** Where the picture lies, px from the number's own left head: for a number that goes on where a picture ends. Else the picture is as wide as the number. */
  box?: Box | null
}

export const CutNumber = memo(function CutNumber({ text, size, src, box }: Props) {
  const seen = usePicture(src), facts = seen === 'gone' ? null : seen
  const { left, top, wide, high } = box ?? NOWHERE
  const vars = useMemo(() => {
    if (!facts || !src) return null
    const part = { left: 0, top: 0, wide: widthOf(text) * size, high: size * LINE }
    const picture = wide ? { left, top, wide, high } : pictureBehind(facts, part.wide, part.high), { raise, dodge } = lightOver(facts, picture, part)
    return { '--art': `url("${src}")`, '--px': `${picture.left}px`, '--py': `${picture.top}px`, '--bw': `${picture.wide}px`, '--bh': `${picture.high}px`, '--raise': raise, '--dodge': `${dodge}%` }
  }, [facts, src, text, size, left, top, wide, high])
  return <span className={`cut-number${vars ? ' is-open' : ''}`} style={cssVars({ '--f': `${size.toFixed(1)}px`, ...vars })}>{text}</span>
})
const NOWHERE: Box = { left: 0, top: 0, wide: 0, high: 0 }
