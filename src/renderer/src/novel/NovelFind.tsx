import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/icons'
import { light, rangeIn } from './dom-text'
import { MOST_HITS, find, type Hit } from './search'

interface Props {
  /** What the paragraphs of the chapter say on the page. */
  texts: readonly string[]
  /** The paragraph on top: the first hit after it is shown. */
  from: number
  /** Paragraphs of the chapter that are on the page. */
  drawn(): Map<number, HTMLElement>
  /** Changes when other paragraphs are on the page. */
  version: unknown
  onGo(hit: Hit): void
  onClose(): void
}

/** What was looked for last, for the next time in this session. */
let lastQuery = ''

/** Find in the chapter: every place is lit, Enter goes to the next one. */
export function NovelFind({ texts, from, drawn, version, onGo, onClose }: Props) {
  const [query, setQuery] = useState(lastQuery)
  const [at, setAt] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const folded = useMemo(() => new Map<number, string>(), [texts]) // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => find(texts, query, folded), [texts, query, folded])
  const latest = useRef({ from, onGo, drawn })
  latest.current = { from, onGo, drawn }

  useEffect(() => { input.current?.select() }, [])
  // Typing shows the first place from here on.
  useEffect(() => {
    lastQuery = query
    if (!hits.length) { setAt(-1); return }
    const next = Math.max(0, hits.findIndex((hit) => hit.n >= latest.current.from))
    setAt(next)
    latest.current.onGo(hits[next])
  }, [hits]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const paragraphs = latest.current.drawn()
    const ranges = (list: Hit[]) => list.flatMap(({ n, start, end }) => { const paragraph = paragraphs.get(n); return paragraph ? [rangeIn(paragraph, start, end)] : [] })
    light('novel-found', ranges(hits))
    light('novel-here', at >= 0 && hits[at] ? ranges([hits[at]]) : [])
  }, [hits, at, version])
  useEffect(() => () => { light('novel-found', []); light('novel-here', []) }, [])

  const go = (step: 1 | -1): void => {
    if (!hits.length) return
    const next = (at + step + hits.length) % hits.length
    setAt(next)
    onGo(hits[next])
  }
  const words = !query.trim() ? '' : !hits.length ? 'Not in this chapter' : `${at + 1} of ${hits.length}${hits.length >= MOST_HITS ? '+' : ''}`
  return (
    <div className="field novel-find" role="search" aria-label="Find in this chapter">
      <Icon name="find" size={18} />
      <input ref={input} type="search" dir="auto" autoFocus value={query} placeholder="Find in this chapter" aria-label="Find in this chapter" data-testid="find-text" spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); go(event.shiftKey ? -1 : 1) }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
        }} />
      <span className="micro" role="status" data-testid="find-count">{words}</span>
      <button type="button" className="field-clear" aria-label="Previous place" title="Previous (Shift+Enter)" disabled={!hits.length} onClick={() => go(-1)}>&#8593;</button>
      <button type="button" className="field-clear" aria-label="Next place" title="Next (Enter)" disabled={!hits.length} onClick={() => go(1)}>&#8595;</button>
      <button type="button" className="field-clear" aria-label="Close" title="Close (Esc)" onClick={onClose}>&#215;</button>
    </div>
  )
}
