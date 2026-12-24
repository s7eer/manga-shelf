import { cssVars } from '../components/common'

interface Props {
  /** How much lies behind, 0 to 1. */
  part: number
  total: number
  /** Strokes there are at most: more stand for several pages each. */
  most: number
}
const strokes = ({ part, total, most }: Props): { count: number; at: number } => {
  const count = Math.max(1, Math.min(total, most))
  return { count, at: Math.min(count, Math.max(1, Math.ceil(part * count))) }
}

/** One stroke for each part of something long, the red one where reading stopped. */
export function Ticks(props: Props) {
  const { count, at } = strokes(props)
  return (
    <span className="ticks page-ticks" aria-hidden="true" style={cssVars({ '--n': count })}>
      {Array.from({ length: count }, (_, index) => <i key={index} className={index + 1 < at ? 'is-read' : index + 1 === at ? 'is-here' : undefined} />)}
    </span>
  )
}
/** The same, small and drawn in one piece: a page of books would need hundreds of single strokes. */
export function Strokes(props: Props) {
  const { count, at } = strokes(props)
  return <span className="strokes" aria-hidden="true" style={cssVars({ '--n': count, '--at': at - 1 })} />
}
/** A green stroke: this came after the book was closed. */
export const Fresh = () => <i className="fresh" aria-hidden="true" />
