import { hangingLetters, isOutline, stuckLetters } from './attached-letters'
import { INK, background, distances, mark, partsOf, type Colour, type Cutout, type Part, type Parts, type Pixels, type Rect } from './cutout'
import { hollowLetters } from './hollow-letters'
import { CRY, apart, blockOf, high, middleOf, sharedRow, tallOf, thickness, touches, wide, within } from './letter-parts'
import type { OldLetters } from './old-letters'
import { isOverDrawing } from './over-drawing'

/** More small parts than this are the tone of a drawing, not a text: they are not compared with one another. */
const TONE = 400
/** The paper in a bubble fills at least this share of the rectangle round it. */
const ROOMY = 0.4
/** Ink smaller than this share of a letter can be a dot of a tone. */
const DOT = 0.5
/** No more letters than this stand in a bubble that is drawn close round them. */
const TIGHT = 10

const lightness = ([r, g, b]: Colour): number => r * 0.3 + g * 0.59 + b * 0.11

/** Looks for the letters of a line on paper of one colour. */
export class LetterFinder {
  /** 1 on ink that is no letter, as far as is known. */
  readonly ink: Uint8Array
  /** 1 on every pixel of a letter, with whatever it goes round. */
  readonly mask: Uint8Array
  parts: Parts
  /** The numbers of the parts that are the paper under the letters. */
  readonly paper = new Set<number>()
  readonly letters: Part[] = []
  /** How tall a capital is, 0 as long as no letter was found. */
  tall = 0
  /** How much of the translator's box the letters fill. */
  filled: number
  /** Ink this small is dirt. */
  private readonly speck: number
  private isStuck = false
  private isHollow = false
  /** The parts that lie in each part. */
  private inner = new Map<number, Part[]>()
  /** Most of the ink is lighter than the paper. */
  private readonly isLight: boolean

  /**
   * `box` and `others`, the boxes of the other lines, in pixels of the cutout. `isBare`: the letters stand straight on a drawing, without paper of one
   * colour, so the cutout is one of cutOutLike.
   */
  constructor(readonly page: Pixels, readonly cut: Cutout, readonly colour: Colour, readonly box: Rect, readonly others: Rect[], readonly unit: number, readonly isBare = false) {
    const { far, width, height } = cut
    this.ink = new Uint8Array(far.length)
    this.mask = new Uint8Array(far.length)
    for (let at = 0; at < far.length; at++) if (far[at] > INK) this.ink[at] = 1
    this.speck = Math.max(3, 8 * unit * unit)
    this.parts = partsOf(this.ink, width, height)
    this.sort()
    const free = this.standingFree(), largest = free.reduce<Part | null>((one, part) => (!one || part.size > one.size ? part : one), null)
    this.isLight = largest !== null && lightness(this.inkOf(largest)) > lightness(colour)
    for (const part of [...free, ...this.beside(free)]) this.take(part)
    for (let round = 0; round < 4 && this.add(hangingLetters(this)); round++);
    this.filled = this.share()
  }

  /** Looks for letters of which only the outline is ink, and says whether these are any. */
  takeHollow(): boolean {
    const hollow = hollowLetters(this)
    if (!hollow) return false
    this.isHollow = true
    this.letters.length = 0
    this.paper.clear()
    this.paper.add(this.parts.of[hollow.paper])
    this.tall = hollow.tall
    this.add(hollow.letters)
    this.filled = this.share()
    return true
  }

  /** How much of the translator's box the letters fill. */
  private share(): number {
    const [l, t, r, b] = this.box, covered = this.letters.reduce((sum, one) => sum + Math.max(0, Math.min(one.right, r) - Math.max(one.left, l)) * Math.max(0, Math.min(one.bottom, b) - Math.max(one.top, t)), 0)
    return Math.min(1, covered / ((r - l) * (b - t)))
  }

  isPaper = (at: number): boolean => this.mask[at] === 1 || this.paper.has(this.parts.of[at])

  /** What was found, and what is left when it is gone. */
  finish(): OldLetters {
    const { cut, colour, ink, mask, letters, unit } = this, paper = new Uint8Array(ink.length), beyond = new Uint8Array(ink.length), dots = new Uint8Array(ink.length)
    const look = (): void => {
      paper.set(mask)
      beyond.fill(0)
      dots.fill(0)
      for (const part of this.parts.list) {
        // A letter that was taken. Paper can begin where one stood.
        if (part.ink && mask[this.parts.rows[part.from]]) continue
        if (part.ink && !part.open && Math.max(wide(part), high(part)) < this.tall * DOT) mark(this.parts, part, dots)
        if (part.ink && (part.open || Math.max(wide(part), high(part)) > this.tall * 2.2)) mark(this.parts, part, beyond)
        else if (part.ink ? this.paper.has(part.around) && part.size <= this.speck : this.paper.has(part.number)) mark(this.parts, part, paper)
      }
    }
    // Between the words over a drawing there is drawing, with their rims on both sides of it. A cry is short, and more often one of its letters is stuck.
    look()
    const drawn = (): boolean => !this.isHollow && !this.isTightBubble(paper) && isOverDrawing(cut, { mask, paper, beyond, dots }, this.block(), this.tall || 14 * unit, letters.length)
    let overDrawing = this.isBare || (letters.length >= CRY && drawn())
    if (!overDrawing) {
      const size = this.tall
      let more = false
      // Where one is gone, the next has paper beside it.
      for (let round = 0; round < 12 && (this.addStuck(size) || (this.tall !== size && this.addStuck(this.tall))); round++) more = true
      // The letters of a cry are not all of one size.
      if (letters.length < CRY && this.addStuck(this.tall * 2)) more = true
      if (this.sweep()) more = true
      if (more) { look(); overDrawing = drawn() } else if (letters.length < CRY) overDrawing = drawn()
    }
    return { cut, colour, mask, stays: ink, paper, beyond, tall: this.tall, block: this.block(), list: letters.map(({ left, top, right, bottom }): Rect => [left, top, right, bottom]), overDrawing, isBare: this.isBare, isStuck: this.isStuck, isPartial: !overDrawing && this.isPartial() }
  }

  /**
   * A small bubble, like that of a sound, can be drawn close round its few letters. But its outline has a shape of its own: it is near them here and far away
   * there. A rim ends equally far from them everywhere.
   */
  private isTightBubble(paper: Uint8Array): boolean {
    if (!this.letters.length || this.letters.length > TIGHT || !this.isEnclosed()) return false
    const { width, height } = this.cut, far = distances(this.mask, width, height), inwards = distances(this.ink, width, height), ends: number[] = []
    let all = 0, broad = 0
    // The black line round white letters is no bubble, also where it runs into the outline of one.
    for (let at = 0; at < far.length; at++) if (paper[at] && far[at]) { all++; if (inwards[at] > 3.5 * this.unit) broad++ }
    if (broad < all * 0.5) return false
    for (let at = width; at < far.length - width; at++) if (paper[at] && far[at] && [at - 1, at + 1, at - width, at + width].some((next) => this.ink[next])) ends.push(far[at])
    ends.sort((a, b) => a - b)
    return ends.length > 60 && ends[(ends.length * 0.8) | 0] > ends[(ends.length * 0.2) | 0] + 4 * this.unit
  }

  /** Letters that are one with the outline. Where a bubble would be open without them, a piece of its outline was taken for one: then they stay. */
  private addStuck(size: number): boolean {
    const isClosed = this.isEnclosed(), pixels: number[] = [], { parts, tall } = this, papers = [...this.paper], many = this.letters.length
    if (!this.add(stuckLetters(this, size, pixels))) return false
    if (!isClosed || this.isEnclosed()) { this.addInner(this.letters.slice(many)); return true }
    for (const at of pixels) { this.ink[at] = 1; this.mask[at] = 0 }
    this.parts = parts; this.tall = tall; this.letters.length = many
    this.sort()
    this.paper.clear()
    for (const number of papers) this.paper.add(number)
    return false
  }

  /** What a letter goes round, like the holes of a hollow B, goes with it. */
  private addInner(letters: Part[]): void {
    const inner = this.parts.list.filter((part) => part.ink && !part.open && !this.mask[this.parts.rows[part.from]] && letters.some((one) => part.left >= one.left && part.top >= one.top && part.right <= one.right && part.bottom <= one.bottom && part.size < one.size))
    for (const part of inner) { mark(this.parts, part, this.ink, 0); mark(this.parts, part, this.mask) }
  }

  /** Ink as large as a letter is left on the paper in the box. */
  private isPartial(): boolean {
    return this.parts.list.some((part) => part.ink && !part.open && !this.mask[this.parts.rows[part.from]] && this.paper.has(part.around) && Math.max(high(part), wide(part)) > this.tall * 0.4 && within(this.parts, part, this.cut.width, this.box) > 0.7)
  }

  /** Takes the crumbs between the letters, which rough strokes leave behind. */
  private sweep(): boolean {
    if (!this.letters.length) return false
    const [l, t, r, b] = this.block(), { list, rows } = this.parts
    const crumbs = list.filter((part) => part.ink && !part.open && part.size <= this.speck * 3 && this.paper.has(part.around) && !this.mask[rows[part.from]] && part.left >= l && part.top >= t && part.right <= r && part.bottom <= b)
    for (const part of crumbs) { mark(this.parts, part, this.ink, 0); mark(this.parts, part, this.mask) }
    return crumbs.length > 0
  }

  /** The rectangle the letters fill; the translator's box when none was found. */
  private block = (): Rect => blockOf(this.letters, this.box)

  /** A letter outside the box is so close to the edge of the cutout that the next one could be cut off. */
  isAtEdge(): boolean {
    const { cut, page, tall, box } = this, near = tall * 1.2
    return this.letters.some(({ left, top, right, bottom }) => (cut.x > 0 && left < near && left < box[0]) || (cut.y > 0 && top < near && top < box[1]) ||
      (cut.x + cut.width < page.width && cut.width - right < near && right > box[2]) || (cut.y + cut.height < page.height && cut.height - bottom < near && bottom > box[3]))
  }

  /** The paper ends all round, as in a bubble or as a rim round each word. */
  isEnclosed(): boolean {
    return this.paper.size > 0 && [...this.paper].every((number) => !this.parts.list[number].open)
  }

  /** They look like a text: most of them are about as tall, and they fill the box from end to end. */
  isText(): boolean {
    const { letters, tall, box } = this, [l, t, r, b] = this.block(), alike = letters.filter((part) => high(part) > tall * 0.6 && high(part) < tall * 1.5)
    return letters.length >= 5 && alike.length > letters.length * 0.6 && r - l > (box[2] - box[0]) * 0.7 && b - t > (box[3] - box[1]) * 0.7
  }

  /** The letters of another finder lie on these. */
  holds(other: LetterFinder): boolean {
    if (other === this) return false
    let all = 0, on = 0
    for (let at = 0; at < this.mask.length; at++) if (other.mask[at]) { all++; if (this.mask[at]) on++ }
    return on > all * 0.5
  }

  /** The colour of a light surface that was taken for a letter on a dark ground, if there is one: it covers much of the box. */
  surface(): Colour | null {
    const { box, page, cut } = this, area = (box[2] - box[0]) * (box[3] - box[1])
    if (!this.isLight) return null
    const part = this.letters.find((one) => wide(one) * high(one) > 0.35 * area && one.size > 0.45 * wide(one) * high(one))
    return part ? background(page, [part.left + cut.x, part.top + cut.y, part.right + cut.x, part.bottom + cut.y], [this.colour]).colour : null
  }

  private sort(): void {
    this.inner.clear()
    for (const part of this.parts.list) if (part.around >= 0) {
      const list = this.inner.get(part.around)
      if (list) list.push(part)
      else this.inner.set(part.around, [part])
    }
  }

  /** The parts that lie in a part, and in those. */
  private inside(part: Part): Part[] {
    return (this.inner.get(part.number) ?? []).flatMap((one) => (one.bottom <= part.bottom ? [one, ...this.inside(one)] : []))
  }

  /** A letter and what it goes round are no ink any more. */
  private take(part: Part): void {
    this.letters.push(part)
    const ones = this.inner.get(part.number)?.length ? [part, ...this.inside(part)] : [part], { rows } = this.parts
    for (const one of ones) for (let row = one.from; row < one.to; row += 2) {
      const from = rows[row], to = rows[row + 1]
      this.ink.fill(0, from, to)
      this.mask.fill(1, from, to)
    }
  }

  /** Letters that were joined to other ink. They are off it now, so the parts are another picture: the paper goes on where they stood. */
  private add(more: Part[]): boolean {
    if (!more.length) return false
    this.isStuck = true
    this.letters.push(...more)
    this.tall ||= tallOf(more)
    const before = [...this.paper].map((number) => this.parts.rows[this.parts.list[number].from])
    this.parts = partsOf(this.ink, this.cut.width, this.cut.height)
    this.sort()
    this.paper.clear()
    for (const at of before) this.paper.add(this.parts.of[at])
    return true
  }

  /** The outline of a bubble or a caption goes round paper with ink on it: it is no letter. A tiny one goes round the whole box, and its letters can hang on it. */
  private isBubble(part: Part): boolean {
    const inner = this.inside(part).filter((one) => one.size > this.speck), [l, t, r, b] = this.box
    const isRound = part.left < l - 1 && part.top < t - 1 && part.right > r + 1 && part.bottom > b + 1
    if (!inner.length) return false
    // Hollow letters that hang together go round paper as well, but round many narrow pieces of it. A bubble is one, which fills most of its place.
    const largest = inner.reduce((one, other) => (!other.ink && (one.ink || other.size > one.size) ? other : one)), filled = largest.size + this.inside(largest).reduce((sum, one) => sum + one.size, 0)
    if (largest.ink || filled < wide(part) * high(part) * ROOMY) return false
    return inner.reduce((sum, one) => sum + (one.ink ? 0 : one.size), 0) > (isRound ? 1 : 2) * part.size && inner.filter((one) => one.ink).length >= (isRound ? 0 : 2)
  }

  /** Paper that is hardly more than what the ink on it needs. Round dots it is more than round letters. */
  private isRim(number: number): boolean {
    const paper = this.parts.list[number]
    if (!paper || paper.open) return false
    const on = (this.inner.get(number) ?? []).filter((part) => part.ink), most = on.every((part) => high(part) < this.tall * 0.45) ? 9 : 3.6
    return paper.size < most * on.reduce((sum, part) => sum + part.size, 0)
  }

  /** The mean colour of the ink of a part. */
  private inkOf(part: Part): Colour {
    const { page: { data, width }, cut, parts: { rows } } = this, sum: Colour = [0, 0, 0]
    for (let row = part.from; row < part.to; row += 2) {
      const y = (rows[row] / cut.width) | 0, on = (y + cut.y) * width + cut.x - y * cut.width
      for (let at = rows[row]; at < rows[row + 1]; at++) for (let one = 0; one < 3; one++) sum[one] += data[(at + on) * 4 + one]
    }
    return [sum[0] / part.size, sum[1] / part.size, sum[2] / part.size]
  }

  /** Ink in the box that touches nothing else. It also says how tall the letters are, and which part is their paper. */
  private standingFree(): Part[] {
    const { parts, cut: { width }, box, paper, speck } = this, { list } = parts
    const inBox = list.filter((part) => part.ink && !part.open && within(parts, part, width, box) >= 0.45 && !this.isBubble(part))
    const usual = tallOf(inBox.filter((part) => part.size > speck)), letters = inBox.filter((part) => !isOutline(parts, part, usual)), own = letters.length ? letters : inBox
    const tall = this.tall = tallOf(own.filter((part) => part.size > speck))
    const under = new Map<number, number>()
    for (const part of own) under.set(part.around, (under.get(part.around) ?? 0) + wide(part) * high(part))
    const all = [...under.values()].reduce((sum, area) => sum + area, 0)
    let main = -1
    for (const [number, area] of under) if (number >= 0 && area > (under.get(main) ?? 0)) main = number
    if (main < 0) {
      // Every letter hangs on the outline. A row of them can part the paper above from the paper below.
      const areas = list.map((part) => (part.ink ? 0 : within(parts, part, width, box) * part.size)), best = areas.reduce((most, area) => Math.max(most, area), 0)
      areas.forEach((area, number) => { if (best && area >= best * 0.3) paper.add(number) })
      return []
    }
    paper.add(main)
    // The box can hold a second bubble, and over a drawing each word has paper of its own, the rim round it. But the drawing has white spots with
    // ink in them, too: those stand by themselves.
    const kept = this.withoutSpecks(own.filter((part) => part.around === main))
    let rest = own.filter((part) => part.around !== main && part.around >= 0)
    for (let more = true; more;) {
      more = false
      rest = rest.filter((part) => {
        const share = (under.get(part.around) ?? 0) / all, isKnown = paper.has(part.around) || share >= 0.35
        const near = share >= 0.08 ? tall * 2 : this.isRim(part.around) ? tall * 1.2 : 0
        if (!isKnown && (!near || !kept.some((other) => apart(part, other) < near))) return true
        kept.push(part)
        paper.add(part.around)
        return !(more = true)
      })
    }
    return kept
  }

  /**
   * The paper of a line can go on into the drawing, where every small stroke stands free as well. What is far smaller than a letter belongs to the
   * lettering when it is next to a letter, or when it is one of several dots. A long thin line does not.
   */
  private withoutSpecks(own: Part[]): Part[] {
    const { tall } = this
    const isSmall = (part: Part): boolean => high(part) < tall * 0.45 && wide(part) < tall * 0.45
    const isDot = (part: Part): boolean => high(part) < wide(part) * 1.8 && wide(part) < high(part) * 1.8 && part.size > 0.55 * wide(part) * high(part)
    const { parts, cut: { width } } = this, tallOnes = own.filter((part) => !isSmall(part)), thick = new Map(tallOnes.map((part) => [part, thickness(parts, part, width)])), least = middleOf([...thick.values()]) * 0.5
    // A corner of the box can reach over a line of the drawing. It is thinner than the letters of the text, and stands by itself.
    const isLine = (part: Part): boolean => tallOnes.length >= CRY && thick.get(part)! < least && !this.isRim(part.around) && !tallOnes.some((one) => thick.get(one)! >= least && apart(part, one) < tall * 0.9)
    const lines = new Set(tallOnes.filter(isLine)), large = tallOnes.filter((part) => !lines.has(part)), dots = own.filter((part) => isSmall(part) && isDot(part)), isTone = own.length - tallOnes.length > TONE
    // Of a tone only what lies between the letters is looked at.
    const [l, t, r, b] = isTone ? blockOf(large, [0, 0, 0, 0]) : [0, 0, Infinity, Infinity], isAmong = (part: Part): boolean => part.right > l - tall && part.left < r + tall && part.bottom > t - tall && part.top < b + tall
    const kept = own.filter((part) => {
      if (lines.has(part) || (wide(part) > tall * 3.5 && high(part) < tall * 0.3)) return false
      if (wide(part) > tall * 2 && high(part) > tall * 1.2 && part.size < 0.1 * wide(part) * high(part)) return false
      if (!isSmall(part) || !large.length || (isAmong(part) && large.some((one) => apart(part, one) < tall * (isDot(part) ? 1 : 0.6)))) return true
      return !isTone && isDot(part) && dots.some((one) => one !== part && Math.abs(high(one) - high(part)) <= 2 && apart(part, one) < high(part) * 5)
    })
    // Beside a sign that is far taller than the letters they are all small. Then each stands in a row with one that is as tall.
    if (isTone) return kept
    const isKept = new Set(kept)
    let rest = own.filter((part) => !isKept.has(part) && isSmall(part))
    for (let more = true; more;) {
      more = false
      rest = rest.filter((part) => {
        if (!kept.some((one) => isSmall(one) && high(one) < high(part) * 1.5 && high(part) < high(one) * 1.5 && apart(part, one) < high(one) * 0.7 && sharedRow(part, one) > high(one) * 0.6)) return true
        kept.push(part)
        return !(more = true)
      })
    }
    return kept
  }

  /**
   * Letters beside the box: like the others, next to one of them, with nothing but paper between. Over a drawing each word has paper of its own,
   * the rim round it: there it is enough that they stand in one row. What stands between two rows is no letter, but a mark of the artist or a pupil.
   */
  private beside(own: Part[]): Part[] {
    const { parts, tall, unit, others, paper, cut: { width }, box: [l, t, r, b] } = this
    if (tall < 6 * unit) return []
    // A drawn word that hangs together is one part and fills the box. Beside it stand the outline of its bubble and the drawing, and nothing is as tall as a letter.
    const large = own.filter((part) => high(part) > tall * 0.5)
    if (large.length === 1 && wide(large[0]) * high(large[0]) > (r - l) * (b - t) * 0.6) return []
    // The few letters of a sound that already fill the box have nothing more above or below: that is the drawing, and the outline of a bubble with gaps.
    const [fl, ft, fr, fb] = blockOf(large, this.box), isWhole = large.length < (tall > 30 * unit ? CRY : 5) && fr - fl > (r - l) * 0.8 && fb - ft > (b - t) * 0.8
    const found = large, taken = new Set(own), out: Part[] = []
    const onRims = [...paper].every((number) => this.isRim(number)), reach: Rect = isWhole ? [l - tall, t, r + tall, b] : [l - tall * 2.5, t - tall * 2.5, r + tall * 2.5, b + tall * 2.5]
    const isFree = (part: Part): boolean => part.ink && !part.open && !taken.has(part) && touches(part, reach) && (!isWhole || (part.top > t - tall * 0.3 && part.bottom < b + tall * 0.3)) && (paper.has(part.around) || (onRims && this.isRim(part.around))) && !others.some((other) => touches(part, other))
    let rest = parts.list.filter((part) => high(part) >= tall * 0.55 && high(part) <= tall * 1.7 && wide(part) <= tall * 6 && part.size >= 0.12 * high(part) * wide(part) && isFree(part))
    if (rest.length) {
      // Where there are many of them it is a drawing made of strokes. Then only those as thick as the letters can be letters.
      const isMany = rest.length > own.length + 6, usual = middleOf(found.map((part) => thickness(parts, part, width))), inks = found.map((part) => this.inkOf(part))
      const ink = [0, 1, 2].map((one) => middleOf(inks.map((colour) => colour[one])))
      rest = rest.filter((part) => thickness(parts, part, width) > (isMany ? usual * 0.7 : usual * 0.5 - 0.15) && this.inkOf(part).every((value, one) => Math.abs(value - ink[one]) < 60))
    }
    // Of words that go down the page the next letter is close. A number further up is another thing.
    const under = b - t > (r - l) * 2.5 ? 0.45 : 0.9
    /** Only what is as tall as a letter makes a row: between two rows of words over a drawing a strip of it looks through. */
    const isBetweenRows = (part: Part): boolean => {
      const inRow = Math.max(...found.filter((other) => high(other) > tall * 0.7).map((other) => sharedRow(other, part) / Math.min(high(other), high(part))))
      return inRow > 0.1 && inRow < 0.6
    }
    for (let more = true; more;) {
      more = false
      rest = rest.filter((part) => {
        const isNear = !isBetweenRows(part) && found.some((other) => {
          const dx = Math.max(0, other.left - part.right, part.left - other.right), dy = Math.max(0, -sharedRow(other, part))
          return ((sharedRow(other, part) > tall * 0.45 && dx < tall * 1.1) || (dy < tall * under && dx < tall * 0.5)) && (onRims || this.isClear(other, part))
        })
        if (isNear) { found.push(part); out.push(part); taken.add(part); paper.add(part.around); more = true }
        return !isNear
      })
    }
    // Dots and commas next to a letter.
    const marks = parts.list.filter((part) => (tall < 30 * unit || Math.min(high(part), wide(part)) > tall * 0.05) && high(part) < tall * 0.5 && wide(part) < tall * 0.5 && part.size > 0.4 * high(part) * wide(part) && isFree(part) && found.some((one) =>
      part.left < one.right + tall * 0.45 && part.right > one.left - tall * 0.45 && part.top < one.bottom + tall * 0.3 && part.bottom > one.top - tall * 0.6))
    // A word that is parted ends with a dash: a flat stroke at half the height of the letter before it.
    const dashes = parts.list.filter((part) => !marks.includes(part) && high(part) < tall * 0.35 && wide(part) >= tall * 0.3 && wide(part) < tall * 1.3 && wide(part) > high(part) * 1.8 && part.size > 0.5 * high(part) * wide(part) && isFree(part) && found.some((one) =>
      high(one) > tall * 0.7 && part.left >= one.right - 1 && part.left < one.right + tall * 0.7 && Math.abs((part.top + part.bottom) / 2 - (one.top + one.bottom) / 2) < tall * 0.25))
    return [...out, ...(marks.length <= found.length + 3 ? marks : []), ...(dashes.length < 4 ? dashes : [])]
  }

  /** Between the middles of two parts there is no outline and no drawing. */
  private isClear(a: Part, b: Part): boolean {
    const { parts: { list, of }, cut: { width } } = this
    const ax = (a.left + a.right) / 2, ay = (a.top + a.bottom) / 2, dx = (b.left + b.right) / 2 - ax, dy = (b.top + b.bottom) / 2 - ay, steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)))
    for (let step = 0; step <= steps; step++) {
      const part = list[of[Math.round(ay + dy * step / steps) * width + Math.round(ax + dx * step / steps)]]
      if (part.ink && part.open) return false
    }
    return true
  }
}
