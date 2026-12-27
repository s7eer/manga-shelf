import { memo, useState, type ReactNode } from 'react'
import { languageOf, type LanguageId } from '../../../shared/languages/index'
import type { NovelBlock } from '../../../shared/novel'
import type { Chapter } from '../../../shared/types'
import type { TranslatedChapter } from './translated'
import type { Drawn } from './column'
import { runs, wayOf, wholeMarks, withItalicTags } from './inline'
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
  /** Its translation, when the reader's language is being shown. */
  translation: TranslatedChapter | null
  /** The language that is being read, translated or original. */
  language: LanguageId
  /** Said under the last chapter there is. */
  last: string | null
  /** Its drive is not connected: said instead of what the file did not do. */
  away: string | null
  onRetry(key: string): void
  /** What the button for that says. */
  tryAgain: string
  /** Go on with the chapter after one that cannot be read; null when there is none. */
  onSkip: ((key: string) => void) | null
  /** Where else a chapter that does not open can be read. */
  elsewhere(chapter: Chapter): ReactNode
  onPicture(src: string, alt: string): void
}

/** One chapter in the column: its name, its text, and room for what is not drawn. */
export const NovelChapter = memo(function NovelChapter({ item, drawn, heights, metrics, translation, language, last, away, onRetry, tryAgain, onSkip, elsewhere, onPicture }: Props) {
  const { chapter, laid, error } = item
  if (!laid) {
    return (
      <article className="novel-chapter" data-chapter={chapter.key} aria-busy={!error}>
        <Head over="" title={chapter.label} />
        {error
          ? <div className="source-state novel-trouble" role="alert">
            <p className="source-state-title">This chapter could not be opened</p>
            <p className="source-state-text">{away ? `${away} is not connected. Try again when it is.` : error}</p>
            <div className="reader-error-actions">
              <button type="button" className="reader-control" onClick={() => onRetry(chapter.key)}>{tryAgain}</button>
              {onSkip && <button type="button" className="reader-control" onClick={() => onSkip(chapter.key)}>Next chapter</button>}
              {elsewhere(chapter)}
            </div>
          </div>
          : <div className="novel-wait" role="status" aria-label="Loading the chapter">{[92, 100, 96, 60, 100, 88, 100, 45].map((width, index) => <i key={index} style={{ width: `${width}%` }} />)}</div>}
      </article>
    )
  }
  // Before its first line is there the chapter is what it always was.
  const lines = translation?.done ? translation.lines : null
  const title = (lines && lines[laid.titled ? 1 : 0]) || laid.title
  const shownTarget = lines !== null
  const target = languageOf(language)
  const over = saidIn(chapter.label, laid.title) ? '' : chapter.label
  const [from, to] = drawn ?? [0, -1]
  return (
    <article className="novel-chapter" data-chapter={chapter.key} dir={shownTarget ? target.direction : laid.text.dir} lang={shownTarget ? target.id : laid.lang} aria-label={title}>
      <Head over={over} title={title} n={laid.titled ? 1 : 0} />
      {laid.chunks.map((chunk, index) => (index >= from && index <= to
        ? <NovelChunk key={index} laid={laid} chunk={chunk} lines={lines} language={language} original={laid.lang} version={translation ? `${translation.edition}/${finished(chunk, translation.lines)}` : ''} onPicture={onPicture} />
        : <div key={index} className="novel-chunk" style={{ height: heights.get(`${chapter.key}/${index}`) ?? guessHeight(chunk, metrics) }} />))}
      {last && <p className="novel-last" dir="auto">{last}</p>}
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

/** How many paragraphs of a group have their translation. */
const finished = (chunk: Chunk, lines: Readonly<Record<number, string>>): number =>
  chunk.blocks.reduce((count, { n }) => count + (n && lines[n] !== undefined ? 1 : 0), 0)

interface ChunkProps {
  laid: Laid
  chunk: Chunk
  lines: Readonly<Record<number, string>> | null
  language: LanguageId
  /** The language of the chapter as it was written. */
  original: string
  /** Changes when a paragraph of this group reads differently: only then is it drawn again. */
  version: string
  onPicture(src: string, alt: string): void
}

const NovelChunk = memo(function NovelChunk({ laid, chunk, lines, language, original, onPicture }: ChunkProps) {
  return (
    <div className="novel-chunk">
      {chunk.blocks.map(({ block, n }, index) => <Block key={index} block={block} n={n} translation={lines?.[n]} dir={laid.text.dir} language={language} original={original} translated={!!lines} onPicture={onPicture} />)}
    </div>
  )
}, (before, after) => before.chunk === after.chunk && before.version === after.version && before.language === after.language && before.original === after.original && (before.lines === null) === (after.lines === null) && before.onPicture === after.onPicture)

function Block({ block, n, translation, dir, language, original, translated, onPicture }: { block: NovelBlock; n: number; translation?: string; dir: 'rtl' | 'ltr'; language: LanguageId; original: string; translated: boolean; onPicture(src: string, alt: string): void }) {
  if (block.k === 'break') return <hr className="novel-break" />
  if (block.k === 'img') return <Picture n={n} src={block.src} alt={block.alt ?? ''} width={block.w} height={block.h} onOpen={onPicture} />
  const text = translation ?? block.t
  const tags = translated && translation !== undefined ? withItalicTags(text) : { text, italic: [] }
  const marks = block.k === 'h' ? tags.italic : [...(translation === undefined ? block.m ?? [] : wholeMarks(block.t, block.m, translation)), ...tags.italic]
  const Tag = block.k === 'h' ? 'h3' : block.k === 'quote' ? 'blockquote' : 'p'
  const way = wayOf(tags.text, { chapter: dir, translated, waits: translated && translation === undefined && needsTranslating(tags.text), direction: languageOf(language).direction })
  return (
    <Tag data-n={n} className={way.guest ? 'novel-guest' : undefined} dir={way.dir} lang={translated && translation !== undefined ? language : original}>
      {runs(tags.text, marks).map((run, index) => {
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
  const [there, setThere] = useState(false)
  if (failed) return <p className="novel-missing" data-n={n || undefined}>{alt ? `Picture: ${alt}` : 'A picture of the book could not be shown.'}</p>
  const known = width && height ? { width: `min(100%, ${width}px, ${Math.round((92 * width) / height)}vh)`, aspectRatio: `${width} / ${height}` } : undefined
  return (
    <figure className="novel-picture" data-n={n || undefined}>
      <button type="button" onClick={() => onOpen(src, alt)} aria-label={alt ? `Show the picture large: ${alt}` : 'Show the picture large'} style={known}>
        <img src={src} alt={alt} decoding="async" draggable={false} data-there={there || undefined} onLoad={() => setThere(true)} onError={() => setFailed(true)} />
      </button>
    </figure>
  )
}
