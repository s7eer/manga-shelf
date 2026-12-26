import { memo, useState, type ReactNode } from 'react'
import { directionOf, type NovelBlock } from '../../../shared/novel'
import type { Chapter } from '../../../shared/types'
import type { ChapterArabic } from './arabic'
import type { Drawn } from './column'
import { runs, wholeMarks } from './inline'
import { guessHeight, type Chunk, type Laid, type Metrics } from './laid'
import { needsTranslating } from './parts'
import type { Item } from './useFlow'

interface Props {
  item: Item
  /** Groups of paragraphs that are drawn; the others are empty boxes of about their height. */
  drawn: Drawn | undefined
  /** Heights of groups that were drawn before, by "chapter/group"; `layout` changes when they no longer hold. */
  heights: ReadonlyMap<string, number>
  layout: string
  metrics: Metrics
  /** Its translation, when Arabic is being shown. */
  arabic: ChapterArabic | null
  /** Said under the last chapter there is. */
  last: string | null
  onRetry(key: string): void
  /** Go on with the chapter after one that cannot be read; null when there is none. */
  onSkip: ((key: string) => void) | null
  /** Where else a chapter that does not open can be read. */
  elsewhere(chapter: Chapter): ReactNode
  onPicture(src: string, alt: string): void
}

/** One chapter in the column: its name, its text, and room for what is not drawn. */
export const NovelChapter = memo(function NovelChapter({ item, drawn, heights, metrics, arabic, last, onRetry, onSkip, elsewhere, onPicture }: Props) {
  const { chapter, laid, error } = item
  if (!laid) {
    return (
      <article className="novel-chapter" data-chapter={chapter.key} aria-busy={!error}>
        <Head over="" title={chapter.label} />
        {error
          ? <div className="source-state novel-trouble" role="alert">
            <p className="source-state-title">This chapter could not be opened</p>
            <p className="source-state-text">{error}</p>
            <div className="reader-error-actions">
              <button type="button" className="reader-control" onClick={() => onRetry(chapter.key)}>Try again</button>
              {onSkip && <button type="button" className="reader-control" onClick={() => onSkip(chapter.key)}>Next chapter</button>}
              {elsewhere(chapter)}
            </div>
          </div>
          : <div className="novel-wait" role="status" aria-label="Loading the chapter">{[92, 100, 96, 60, 100, 88, 100, 45].map((width, index) => <i key={index} style={{ width: `${width}%` }} />)}</div>}
      </article>
    )
  }
  const lines = arabic?.lines ?? null
  const title = (lines && lines[laid.titled ? 1 : 0]) || laid.title
  const mostlyArabic = !!arabic && arabic.done > 0
  const over = saidIn(chapter.label, laid.title) ? '' : chapter.label
  const [from, to] = drawn ?? [0, -1]
  return (
    <article className="novel-chapter" data-chapter={chapter.key} dir={mostlyArabic ? 'rtl' : laid.text.dir} lang={mostlyArabic ? 'ar' : laid.lang} aria-label={title}>
      <Head over={over} title={title} n={laid.titled ? 1 : 0} />
      {laid.chunks.map((chunk, index) => (index >= from && index <= to
        ? <NovelChunk key={index} laid={laid} chunk={chunk} lines={lines} version={arabic ? `${arabic.edition}/${finished(chunk, arabic.lines)}` : ''} onPicture={onPicture} />
        : <div key={index} className="novel-chunk" style={{ height: heights.get(`${chapter.key}/${index}`) ?? guessHeight(chunk, metrics) }} />))}
      {last && <p className="novel-last">{last}</p>}
    </article>
  )
})

const wordsOf = (text: string): string => ` ${text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
/** The chapter's own heading says the name it goes by in the list ("Chapter 3" and "Chapter 3: Rain"): once is enough. */
const saidIn = (label: string, title: string): boolean => wordsOf(title).startsWith(wordsOf(label))

function Head({ over, title, n }: { over: string; title: string; n?: number }) {
  return (
    <header className="novel-head">
      {over && <p className="novel-over" dir="auto">{over}</p>}
      <h2 className="novel-title" dir="auto" data-n={n}>{title}</h2>
    </header>
  )
}

/** How many paragraphs of a group have their Arabic. */
const finished = (chunk: Chunk, lines: Readonly<Record<number, string>>): number =>
  chunk.blocks.reduce((count, { n }) => count + (n && lines[n] !== undefined ? 1 : 0), 0)

interface ChunkProps {
  laid: Laid
  chunk: Chunk
  lines: Readonly<Record<number, string>> | null
  /** Changes when a paragraph of this group reads differently: only then is it drawn again. */
  version: string
  onPicture(src: string, alt: string): void
}

const NovelChunk = memo(function NovelChunk({ laid, chunk, lines, onPicture }: ChunkProps) {
  return (
    <div className="novel-chunk">
      {chunk.blocks.map(({ block, n }, index) => <Block key={index} block={block} n={n} arabic={lines?.[n]} dir={laid.text.dir} translated={!!lines} onPicture={onPicture} />)}
    </div>
  )
}, (before, after) => before.chunk === after.chunk && before.version === after.version && (before.lines === null) === (after.lines === null) && before.onPicture === after.onPicture)

function Block({ block, n, arabic, dir, translated, onPicture }: { block: NovelBlock; n: number; arabic?: string; dir: 'rtl' | 'ltr'; translated: boolean; onPicture(src: string, alt: string): void }) {
  if (block.k === 'break') return <hr className="novel-break" />
  if (block.k === 'img') return <Picture n={n} src={block.src} alt={block.alt ?? ''} width={block.w} height={block.h} onOpen={onPicture} />
  const text = arabic ?? block.t
  const marks = block.k === 'h' ? undefined : arabic === undefined ? block.m : wholeMarks(block.t, block.m, arabic)
  const Tag = block.k === 'h' ? 'h3' : block.k === 'quote' ? 'blockquote' : 'p'
  /*
   * A paragraph that waits for its translation runs its own way. So does a line in other letters ("LEVEL UP!"
   * in an Arabic chapter), or its signs would stand on the wrong side; it stays on the side of the others.
   * A line of nothing but signs ("...") waits for nothing and goes with the lines around it.
   */
  const waits = translated && arabic === undefined && needsTranslating(text)
  const own = waits ? dir : /\p{L}/u.test(text) ? directionOf(text) : undefined
  const guest = !waits && own !== undefined && own !== (translated ? 'rtl' : dir)
  return (
    <Tag data-n={n} className={guest ? 'novel-guest' : undefined} dir={translated || guest ? own : undefined} lang={translated && arabic !== undefined ? 'ar' : undefined}>
      {runs(text, marks).map((run, index) => {
        const inner = run.said ? <span className="novel-said">{run.text}</span> : run.text
        const slanted = run.italic ? <em>{inner}</em> : inner
        return run.bold ? <strong key={index}>{slanted}</strong> : run.italic || run.said ? <span key={index}>{slanted}</span> : run.text
      })}
    </Tag>
  )
}

/** A picture of the book in its place. Its room is kept free when its size is known; a press shows it over the whole window. */
function Picture({ n, src, alt, width, height, onOpen }: { n: number; src: string; alt: string; width?: number; height?: number; onOpen(src: string, alt: string): void }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <p className="novel-missing" data-n={n || undefined}>{alt ? `Picture: ${alt}` : 'A picture of the book could not be shown.'}</p>
  const known = width && height ? { width: `min(100%, ${width}px, ${Math.round((92 * width) / height)}vh)`, aspectRatio: `${width} / ${height}` } : undefined
  return (
    <figure className="novel-picture" data-n={n || undefined}>
      <button type="button" onClick={() => onOpen(src, alt)} aria-label={alt ? `Show the picture large: ${alt}` : 'Show the picture large'} style={known}>
        <img src={src} alt={alt} decoding="async" draggable={false} onError={() => setFailed(true)} />
      </button>
    </figure>
  )
}
