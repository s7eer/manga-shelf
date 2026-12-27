/** A number cut out of the black: one looks through it into the picture of what it belongs to. Grey while there is none. */
import { memo, useMemo } from 'react'
import { widthOf } from '../home/day-page'
import '../home/letters'
import { cssVars } from '../components/common'
import { layersOf } from '../home/pic-vars'
import { LINE, lightOver } from './cut-number'
import { usePicture } from './look-once'
import { pictureBehind, type Box } from './strip-picture'

interface Props {
  text: string
  /** The size of its digits, px. */
  size: number
  /** The address of the picture, or null. */
  src: string | null
  /** The address it is shown from, where a smaller copy does. */
  shown?: string | null
  /** Where the picture lies, px from the number's own left head: for a number that goes on where a picture ends. Else the picture is as wide as the number. */
  box?: Box | null
}

export const CutNumber = memo(function CutNumber({ text, size, src, shown = src, box }: Props) {
  const seen = usePicture(src), facts = seen === 'gone' ? null : seen
  const { left, top, wide, high } = box ?? NOWHERE
  const vars = useMemo(() => {
    if (!facts || !src) return null
    const part = { left: 0, top: 0, wide: widthOf(text) * size, high: size * LINE }
    const picture = wide ? { left, top, wide, high } : pictureBehind(facts, part.wide, part.high)
    return { '--art': `url("${shown}")`, '--px': `${picture.left}px`, '--py': `${picture.top}px`, '--bw': `${picture.wide}px`, '--bh': `${picture.high}px`, ...layersOf(lightOver(facts, picture, part)) }
  }, [facts, src, shown, text, size, left, top, wide, high])
  return <span className={`cut-number${vars ? ' is-open' : ''}`} style={cssVars({ '--f': `${size.toFixed(1)}px`, ...vars })}>{text}</span>
})
const NOWHERE: Box = { left: 0, top: 0, wide: 0, high: 0 }
