import { isParagraph, type NovelBlock, type NovelText } from '../../../shared/novel'
import { languageOf } from './sentences'

/**
 * A chapter ready to be laid out. Its blocks are cut into groups that are put on the page and taken off
 * it together, so a chapter of 20,000 paragraphs costs no more than the few that are near the window.
 */
export interface Laid {
  text: NovelText
  /** The language it is in ("en"), by its letters. */
  lang: string
  /** What is printed over the chapter: its own heading when it has one, else the name it goes by. */
  title: string
  /** The title is paragraph 1 of the text. If not, it is paragraph 0 for the translation. */
  titled: boolean
  /** Paragraph texts; paragraph 1 is at 0. In a chapter of nothing but pictures these are counted, as paragraphs without words. */
  paragraphs: string[]
  /** Words before each paragraph: `words[n - 1]` lie before paragraph n, the last entry is all of them. */
  words: number[]
  chunks: Chunk[]
}

export interface Placed {
  block: NovelBlock
  /** Paragraph number, or 0 for a pause, and for a picture between paragraphs. */
  n: number
}

export interface Chunk {
  blocks: Placed[]
  /** Paragraph numbers in it, first and last. A chunk without any has the number that comes next, twice. */
  first: number
  last: number
}

const CHUNK_BLOCKS = 40
const CHUNK_CHARS = 9000
/** A picture is looked at for as long as it takes to read so many words. */
const PICTURE_WORDS = 40

/** Chinese and Japanese run on without spaces: about this many of their letters are read like one word. */
const LETTERS_PER_WORD = 1.7
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g

/** How much there is to read, in words. */
export function countWords(text: string): number {
  const unspaced = text.match(UNSPACED)?.length ?? 0
  const spaced = (unspaced ? text.replace(UNSPACED, ' ') : text).match(/[\p{L}\p{M}\p{N}'’]+/gu)?.length ?? 0
  return spaced + Math.round(unspaced / LETTERS_PER_WORD)
}

export function layOut(text: NovelText, name: string): Laid {
  const { blocks } = text
  const titled = blocks[0]?.k === 'h'
  // Many a light novel begins with its pictures: they are what is read there, and where a place can be.
  const pictured = !blocks.some((block) => isParagraph(block) && block.k !== 'h')
  const paragraphs: string[] = []
  const words: number[] = [0]
  const chunks: Chunk[] = []
  let open: Placed[] = []
  let chars = 0
  let from = 1
  const close = (): void => {
    if (!open.length) return
    chunks.push({ blocks: open, first: from, last: Math.max(from, paragraphs.length) })
    open = []
    chars = 0
    from = paragraphs.length + 1
  }
  for (const [index, block] of blocks.entries()) {
    const said = isParagraph(block) ? block.t : null
    const counted = said !== null || (pictured && block.k === 'img')
    if (counted) {
      paragraphs.push(said ?? '')
      words.push(words[words.length - 1] + (said === null ? PICTURE_WORDS : countWords(said)))
      chars += said?.length ?? 0
    }
    // The heading a chapter begins with is drawn as its title, over the chunks.
    if (index === 0 && titled) { from = 2; continue }
    open.push({ block, n: counted ? paragraphs.length : 0 })
    if (open.length >= CHUNK_BLOCKS || chars >= CHUNK_CHARS) close()
  }
  close()
  return { text, lang: languageOf(paragraphs.slice(0, 40).join(' '), text.lang), title: titled ? paragraphs[0] : text.title.trim() || name, titled, paragraphs, words, chunks }
}

/** The chunk that holds a paragraph. */
export function chunkOf(laid: Pick<Laid, 'chunks'>, n: number): number {
  let low = 0
  let high = laid.chunks.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (laid.chunks[middle].first <= n) low = middle
    else high = middle - 1
  }
  return Math.max(0, low)
}

/** Words before a place in the chapter: paragraph n, `part` of the way through it. */
export function wordsBefore({ words }: Pick<Laid, 'words'>, n: number, part = 0): number {
  const at = Math.min(Math.max(1, n), words.length - 1)
  return at < 1 ? 0 : words[at - 1] + (words[at] - words[at - 1]) * part
}

/** How far through the chapter, 0 to 1: with nothing left above the window it is the start, with nothing below it the end. */
export const share = (above: number, below: number): number => (above + below > 0 ? above / (above + below) : 1)

/** What a chapter is measured in to guess the height of a part of it that is not on the page. */
export interface Metrics {
  /** Letters in a line. */
  letters: number
  line: number
  /** Space under a paragraph. */
  gap: number
  /** Width of the column. */
  width: number
}

/** About how tall a chunk is. It only has to be near: the place in the text never depends on it. */
export function guessHeight({ blocks }: Chunk, { letters, line, gap, width }: Metrics): number {
  let height = 0
  for (const { block } of blocks) {
    if (block.k === 'break') height += line * 2 + gap
    else if (block.k === 'img') height += (block.w && block.h ? Math.min(block.h, (width * block.h) / block.w) : width) + gap * 3
    else height += (Math.floor(block.t.length / letters) + 1) * line * (block.k === 'h' ? 2 : 1) + gap
  }
  return Math.max(1, Math.round(height))
}
