import { chunkOf, type Laid } from './laid'

/**
 * The text on the page: which paragraph is at a height of the window, where a
 * paragraph is, and which groups of paragraphs are near enough to be drawn. It
 * reads all of this off the page itself, so it is right at any letter size.
 */

/** A place in the text. It means the same after the letters grew, the window shrank or the language changed. */
export interface Place {
  /** Chapter key. */
  key: string
  /** Paragraph number, from 1. */
  n: number
  /** How much of the paragraph lies above the line, 0 to 1. */
  part: number
  /** Pixels between the line and the paragraph, when a title or a picture is there. */
  gap: number
  /** The top of the chapter is the top of the window: it stays there, whatever the letters do. */
  start?: boolean
}

/** Where a saved paragraph is gone to: the first one shows the chapter's name as well. */
export const placeOf = (key: string, n: number): Place => ({ key, n: Math.max(1, n), part: 0, gap: 0, ...(n <= 1 ? { start: true } : {}) })

/** First and last group of a chapter that is drawn. */
export type Drawn = readonly [from: number, to: number]

/** A chapter of up to this many groups is always drawn whole: nothing about it has to be guessed. */
const WHOLE = 12

export class Column {
  constructor(private readonly root: HTMLElement, private readonly laidOf: (key: string) => Laid | null) {}

  private articles(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-chapter]')]
  }

  article(key: string): HTMLElement | null {
    return this.articles().find((element) => element.dataset.chapter === key) ?? null
  }

  /** The paragraph at height `y` of the window: the first one that ends below it. */
  at(y: number): Place | null {
    const articles = this.articles()
    if (!articles.length) return null
    let article = articles[0]
    for (const next of articles) if (next.getBoundingClientRect().top <= y) article = next
    const key = article.dataset.chapter!
    const laid = this.laidOf(key)
    if (!laid?.paragraphs.length || Math.abs(article.getBoundingClientRect().top) < 2) return placeOf(key, 1)
    const title = article.querySelector<HTMLElement>('.novel-head [data-n]')
    if (title) {
      const box = title.getBoundingClientRect()
      if (box.bottom > y) return placed(key, 1, box, y)
    }
    const chunks = article.getElementsByClassName('novel-chunk')
    for (let index = firstBelow(chunks, y); index < chunks.length; index++) {
      const chunk = laid.chunks[index]
      if (!chunks[index].firstElementChild) {
        // Not drawn yet: about where it will be.
        const box = chunks[index].getBoundingClientRect()
        const many = chunk.last - chunk.first + 1
        const along = Math.min(many - 0.001, Math.max(0, ((y - box.top) / Math.max(1, box.height)) * many))
        return { key, n: chunk.first + Math.floor(along), part: along % 1, gap: 0 }
      }
      for (const paragraph of chunks[index].querySelectorAll<HTMLElement>('[data-n]')) {
        const box = paragraph.getBoundingClientRect()
        if (box.bottom > y) return placed(key, Number(paragraph.dataset.n), box, y)
      }
    }
    return { key, n: laid.paragraphs.length, part: 1, gap: 0 }
  }

  element(key: string, n: number): HTMLElement | null {
    return this.article(key)?.querySelector<HTMLElement>(`[data-n="${n}"]`) ?? null
  }

  /** The height in the window at which a place is now, or null when its chapter is not on the page. */
  find({ key, n, part, gap }: Place): number | null {
    const paragraph = this.element(key, n)
    if (paragraph) {
      const box = paragraph.getBoundingClientRect()
      return box.top + part * box.height - gap
    }
    const article = this.article(key)
    const laid = this.laidOf(key)
    if (!article || !laid?.chunks.length) return article ? article.getBoundingClientRect().top : null
    const index = chunkOf(laid, n)
    const { first, last } = laid.chunks[index]
    const box = article.getElementsByClassName('novel-chunk')[index]?.getBoundingClientRect()
    // A saved place may lie behind the end of a text that became shorter.
    return box ? box.top + Math.min(1, Math.max(0, n - first + part) / (last - first + 1)) * box.height : null
  }

  /** Scroll so that a place is at height `y`. */
  goTo(place: Place, y: number): boolean {
    const now = place.start ? this.article(place.key)?.getBoundingClientRect().top ?? null : this.find(place)
    if (now === null) return false
    const by = now - (place.start ? 0 : y)
    if (Math.abs(by) >= 0.5) this.root.scrollTop += by
    return true
  }

  /**
   * Which groups to draw, by chapter: those within `reach` pixels of the window. Gives `before` back
   * unchanged as long as everything within half of that is drawn, so scrolling mostly costs nothing.
   */
  near(before: ReadonlyMap<string, Drawn>, reach: number): ReadonlyMap<string, Drawn> {
    const height = this.root.clientHeight
    let changed = false
    const next = new Map<string, Drawn>()
    for (const article of this.articles()) {
      const key = article.dataset.chapter!
      const chunks = article.getElementsByClassName('novel-chunk')
      if (!chunks.length) continue
      const all: Drawn = [0, chunks.length - 1]
      const old = before.get(key)
      if (chunks.length <= WHOLE) { next.set(key, all); if (!old || old[1] !== all[1]) changed = true; continue }
      const within = (room: number): Drawn => [Math.min(all[1], firstBelow(chunks, -room)), Math.min(all[1], firstBelow(chunks, height + room))]
      const needed = within(reach / 2)
      if (old && old[0] <= needed[0] && old[1] >= needed[1]) { next.set(key, old); continue }
      next.set(key, within(reach))
      changed = true
    }
    return changed || next.size !== before.size ? next : before
  }

  /** The real heights of the groups that are drawn, by "chapter/group", for when they are taken off the page. */
  measure(into: Map<string, number>): void {
    for (const article of this.articles()) {
      const chunks = article.getElementsByClassName('novel-chunk')
      for (let index = 0; index < chunks.length; index++) {
        if (chunks[index].firstElementChild) into.set(`${article.dataset.chapter}/${index}`, chunks[index].getBoundingClientRect().height)
      }
    }
  }
}

const placed = (key: string, n: number, box: DOMRect, y: number): Place =>
  (box.top >= y ? { key, n, part: 0, gap: box.top - y } : { key, n, part: Math.min(1, (y - box.top) / Math.max(1, box.height)), gap: 0 })

/** The first element that ends below `y`; they follow each other downwards. */
function firstBelow(elements: HTMLCollectionOf<Element>, y: number): number {
  let low = 0
  let high = elements.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (elements[middle].getBoundingClientRect().bottom > y) high = middle
    else low = middle + 1
  }
  return low
}
