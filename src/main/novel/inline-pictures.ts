import type { NovelBlock } from '../../shared/novel'
import type { InLine } from './blocks'
import { EASTERN, isText, joined } from './line'

/**
 * Small pictures in the middle of a line: a rare sign that the letters of a Japanese book do not have, the first letter of
 * a chapter, a smiley. The reader shows a picture on a line of its own, and there such a one cuts a sentence in two. So it
 * becomes the sign it stands for, and the sentence is whole again.
 */

/** Ornaments. They were never shown. */
const TINY = 48
/** A sign in a line, drawn large enough for a good screen. */
const SIGN = 160
/** The first letter of a chapter can be as high as many lines. */
const LETTER = 400

type Picture = Extract<NovelBlock, { k: 'img' }>
export interface Size { width: number; height: number }

const signs = new Intl.Segmenter()
/** What a picture stands for, when its description is a sign or two. */
function signIn(alt = ''): string | null {
  const text = alt.trim()
  return text && text.length <= 40 && [...signs.segment(text)].length <= 2 ? text : null
}

/** What is read in the place of a picture: a sign, nothing (''), or null when it stays a picture. */
function readAs({ alt }: Picture, { before, after }: InLine, { width, height }: Size, words: { before: string; after: string }): string | null {
  if (before === null && after === null) return null
  const largest = Math.max(width, height)
  const sign = signIn(alt)
  if (before === null && after === '' && sign && /^[\p{P}]*\p{L}$/u.test(sign) && /^\p{L}/u.test(words.after) && largest <= LETTER) return sign
  if (largest > SIGN) return null
  if (sign) return sign
  // In print this stands for a sign that is not there.
  if (EASTERN.test(words.before.slice(-1) || words.after[0] || '')) return '〓'
  return largest < TINY ? '' : null
}

/** The blocks of a chapter with their pictures' sizes, and every paragraph in one piece that only a sign had cut. */
export function readThrough(blocks: readonly NovelBlock[], inline: ReadonlyMap<NovelBlock, InLine>, sizeOf: (src: string) => Size | null | undefined): NovelBlock[] {
  const out: NovelBlock[] = []
  /** Signs that wait for the words behind them. `goesOn`: the paragraph they belong to is the last block. */
  let held: { text: string; goesOn: boolean } | null = null
  const last = (): NovelBlock | undefined => out[out.length - 1]
  const letGo = (): void => {
    if (!held) return
    const { text, goesOn } = held
    const before = last()
    held = null
    if (goesOn && isText(before)) out[out.length - 1] = joined([before, { k: 'p', t: '' }], [text.trimEnd()])
    else if (text.trim()) out.push({ k: 'p', t: text.trim() })
  }
  blocks.forEach((block, index) => {
    if (block.k !== 'img') {
      if (!held || !isText(block)) { letGo(); out.push(block); return }
      const { text, goesOn } = held
      const before = last()
      held = null
      if (goesOn && isText(before)) out[out.length - 1] = joined([before, block], [text])
      else out.push(text.trim() ? joined([{ k: block.k, t: text.trimStart() }, block], ['']) : block)
      return
    }
    const size = sizeOf(block.src)
    const place = inline.get(block)
    const next = blocks[index + 1]
    const before = last()
    const goesOn: boolean = held ? held.goesOn : !!place && place.before !== null && isText(before)
    const text = size && place ? readAs(block, place, size, { before: held?.text.trimEnd() || (goesOn && isText(before) ? before.t : ''), after: isText(next) ? next.t : '' }) : null
    if (text === null || !place) {
      letGo()
      if (!size) out.push(block)
      else if (Math.max(size.width, size.height) >= TINY) out.push({ ...block, w: size.width, h: size.height })
      return
    }
    const blank = held ? '' : place.before ?? ''
    // Where nothing takes its place, one blank is enough.
    held = { text: (held?.text ?? '') + blank + text + (text || !blank ? place.after ?? '' : ''), goesOn }
    if (place.after === null) letGo()
  })
  letGo()
  return out
}
