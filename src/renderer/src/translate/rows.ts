/** Which words of a line stand together in a row. */

/** Words that lean on the next one: a row does not end with them where that can be helped. */
const LEANING = new Set('لا في من أن إن عن على إلى ما لم لن قد يا هل أو ثم بل كل مع حتى كي بلا أي هذا هذه ذلك تلك غير سوى بين منذ عند لو كأن لأن لكن بأن'.split(' '))
/** What a row should not end with: such a word, or the first one of a name in quotes. */
const leansOn = (word: string): boolean => LEANING.has(word) || LEANING.has(word.replace(/^[وف]/, '')) || /^\p{L}*[«(][^»)]*$/u.test(word)
/** What it ends with well: a comma, or the end of a sentence. */
const restsAt = (word: string): boolean => /[،؛:.!؟…]$/.test(word)

/** The words of a line, measured. */
export class Measured {
  readonly words: string[]
  /** The longest word, and all of them in one row. */
  readonly longest: number
  readonly all: number
  private readonly upTo = [0]
  private readonly space: number
  private readonly ending: number[]
  /** Notes of `breaks`: for every row and every word, the least cost of the rows up to there, and where the last of them begins. */
  private readonly cost: Float64Array
  private readonly from: Int32Array

  constructor(text: string, width: (words: string) => number) {
    this.words = text.split(' ')
    this.ending = this.words.map((word) => (leansOn(word) ? 1 : restsAt(word) ? -1 : 0))
    this.space = width(' ')
    const wide = this.words.map(width)
    for (const one of wide) this.upTo.push(this.upTo[this.upTo.length - 1] + one)
    this.longest = Math.max(...wide)
    this.all = this.length(0, this.words.length)
    this.cost = new Float64Array((this.words.length + 1) ** 2)
    this.from = new Int32Array(this.cost.length)
  }

  /** Words `from` to `to - 1` in one row. */
  length = (from: number, to: number): number => this.upTo[to] - this.upTo[from] + this.space * (to - from - 1)
  text = (from: number, to: number): string => this.words.slice(from, to).join(' ')
  /** How badly a row ends with this word. */
  ends = (at: number): number => this.ending[at]

  /** Can the words be set in rows no wider than these? */
  fill(rooms: number[], most: number): boolean {
    let from = 0
    for (const room of rooms) {
      const wide = Math.min(room, most)
      let to = from
      while (to < this.words.length && this.length(from, to + 1) <= wide) to++
      from = to
      if (from === this.words.length) return true
    }
    return false
  }

  /** Where to break so that every row is filled alike; null when a row would stay empty or they do not fit. The answer is where each row begins, and the end. */
  breaks(rooms: number[]): number[] | null {
    const { words, length, cost, from } = this, count = rooms.length, total = words.length, wide = total + 1, share = this.all / rooms.reduce((sum, room) => sum + room, 0)
    cost.fill(Infinity, 0, (count + 1) * wide)
    cost[0] = 0
    for (let row = 0; row < count; row++) for (let start = row; start < total; start++) {
      const before = cost[row * wide + start]
      if (before === Infinity) continue
      for (let end = start + 1; end <= total - (count - row - 1); end++) {
        const long = length(start, end)
        if (long > rooms[row]) break
        const off = long / rooms[row] - share, next = before + off * off + (end < total ? 0.13 * this.ends(end - 1) : 0), to = (row + 1) * wide + end
        if (next < cost[to]) { cost[to] = next; from[to] = start }
      }
    }
    if (cost[count * wide + total] === Infinity) return null
    const cuts = [total]
    for (let row = count, end = total; row > 0; row--) { end = from[row * wide + end]; cuts.unshift(end) }
    return cuts
  }
}
