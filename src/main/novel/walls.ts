import type { NovelBlock, NovelMark } from '../../shared/novel'
import { isText, type TextBlock } from './line'

/**
 * A chapter whose paragraphs were lost on the way: on the site or in the file it is one endless line, forty windows high.
 * The place in a chapter is a paragraph, so nobody would find the way back into it. It is cut at the ends of its
 * sentences, and nothing of it is left out. A long paragraph among others stays as its author wrote it.
 */
const WALL = 4000
/** Most of the chapter has to be like that. */
const MOST = 0.7
const PIECE = 450
/** With a quote that never ends no sentence would be good enough. */
const LONGEST = 1200

const SENTENCE_END = /[.!?؟…。！？]+["”»’)\]」』]*(?:\s+|(?<=[。！？」』]))/g
const OPENS = /[«“„「『]/g
const CLOSES = /[»”」』]/g
const count = (text: string, sign: RegExp): number => text.match(sign)?.length ?? 0

function cut(block: TextBlock): TextBlock[] {
  const { t } = block
  const marks: readonly NovelMark[] = ('m' in block && block.m) || []
  const places = [0]
  let open = 0
  let seen = 0
  for (const { 0: end, index } of t.matchAll(SENTENCE_END)) {
    const at = index + end.length
    const since = t.slice(seen, at)
    open = Math.max(0, open + count(since, OPENS) - count(since, CLOSES))
    seen = at
    const length = at - places[places.length - 1]
    // What somebody says stays together.
    if (length >= PIECE && t.length - at > PIECE / 3 && (open === 0 || length >= LONGEST)) { places.push(at); open = 0 }
  }
  return places.map((from, index): TextBlock => {
    const to = places[index + 1] ?? t.length
    const text = t.slice(from, to).trimEnd()
    const m = marks.flatMap(([a, b, style]): NovelMark[] => (b > from && a < from + text.length ? [[Math.max(a, from) - from, Math.min(b - from, text.length), style]] : []))
    return block.k === 'h' ? { k: 'h', t: text } : { k: block.k, t: text, ...(m.length ? { m } : {}) }
  })
}

export function withoutWalls(blocks: NovelBlock[]): NovelBlock[] {
  const letters = (list: readonly TextBlock[]): number => list.reduce((sum, { t }) => sum + t.length, 0)
  const texts = blocks.filter(isText)
  const walls = texts.filter(({ t }) => t.length > WALL)
  return walls.length && letters(walls) >= letters(texts) * MOST ? blocks.flatMap((block) => (isText(block) && block.t.length > WALL ? cut(block) : [block])) : blocks
}
