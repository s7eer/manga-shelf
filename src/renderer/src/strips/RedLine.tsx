/** The red line: here is where the reader was. It stands between pictures, higher than they are, or lies across a list. */
import { cssVars } from '../components/common'

interface Props {
  /** "You were here", "You are at 289". Without words the line stands alone. */
  words?: string
  /** A quieter line under them: "Sunday, 21:40". */
  when?: string
  /** It lies across a list. In an <ol> it is one of its rows. */
  across?: 'div' | 'li'
  /** The height of the books it stands between, px: they are upright, so at its head it keeps away from the next one, in a row with a gap of --s3. A row of strips tells it by itself. */
  high?: number
}

export function RedLine({ words, when, across, high }: Props) {
  const label = [words ?? 'You were here', when].filter(Boolean).join(', ')
  if (across) {
    const Row = across
    return <Row className="red-across" role="separator" aria-label={label}><i aria-hidden="true" />{words}{when && <small>{when}</small>}</Row>
  }
  return (
    <span className={`red-line${words ? '' : ' is-bare'}${high ? ' is-by-books' : ''}`} role="separator" aria-label={label} style={high ? cssVars({ '--h': `${high}px` }) : undefined}>
      <i aria-hidden="true" />{words && <b>{words}{when && <small>{when}</small>}</b>}
    </span>
  )
}
