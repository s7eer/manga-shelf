/**
 * LZMA and LZMA2, the packing inside 7z files, in plain TypeScript: the tar.exe
 * of Windows 10 cannot read them, and the one of Windows 11 leaves out every
 * page whose name is not in the PC's own alphabet. Written from the
 * specification that is in the public domain. The block is unpacked into one
 * buffer, which is the dictionary at the same time.
 */
export class LzmaError extends Error {}

const LEN_LOW = 2
const LEN_MID = 2 + 128
const LEN_HIGH = 2 + 256
const LEN_SIZE = 2 + 256 + 256
const START_POS_MODEL = 4
const END_POS_MODEL = 14
/** Unpacked bytes between two pauses, about 5 ms of work. */
const STEP = 64 * 1024

/** Lets everything else in the process have its turn. */
const pause = (): Promise<void> => new Promise((done) => setImmediate(done))

class Decoder {
  private lc = 0
  private lp = 0
  private pb = 0
  private literal = new Uint16Array(0)
  private readonly isMatch = new Uint16Array(12 * 16)
  private readonly isRep = new Uint16Array(12)
  private readonly isRepG0 = new Uint16Array(12)
  private readonly isRepG1 = new Uint16Array(12)
  private readonly isRepG2 = new Uint16Array(12)
  private readonly isRep0Long = new Uint16Array(12 * 16)
  private readonly posSlot = new Uint16Array(4 * 64)
  private readonly posSpecial = new Uint16Array(128)
  private readonly posAlign = new Uint16Array(16)
  private readonly matchLen = new Uint16Array(LEN_SIZE)
  private readonly repLen = new Uint16Array(LEN_SIZE)
  private state = 0
  private rep0 = 0
  private rep1 = 0
  private rep2 = 0
  private rep3 = 0
  // Range coder
  private inPos = 0
  private inEnd = 0
  private range = 0
  private code = 0
  outPos = 0
  /** Bytes of a match that did not fit into the last step. */
  private left = 0
  /** An end mark was met. */
  ended = false
  /** Where the dictionary begins in `out` (LZMA2 can forget what came before). */
  private dictStart = 0

  constructor(private readonly input: Uint8Array, private readonly out: Uint8Array) {}

  setProps(byte: number): void {
    if (byte >= 9 * 5 * 5) throw new LzmaError('Unknown settings.')
    this.lc = byte % 9
    this.lp = Math.floor(byte / 9) % 5
    this.pb = Math.floor(byte / 45)
    const size = 0x300 << (this.lc + this.lp)
    if (this.literal.length !== size) this.literal = new Uint16Array(size)
  }

  resetDictionary(): void {
    this.dictStart = this.outPos
  }

  resetState(): void {
    for (const table of [this.literal, this.isMatch, this.isRep, this.isRepG0, this.isRepG1, this.isRepG2, this.isRep0Long,
      this.posSlot, this.posSpecial, this.posAlign, this.matchLen, this.repLen]) table.fill(1024)
    this.state = this.rep0 = this.rep1 = this.rep2 = this.rep3 = this.left = 0
  }

  startRange(at: number, end: number): void {
    const { input } = this
    if (end - at < 5 || end > input.length) throw new LzmaError('The data ends too early.')
    this.inPos = at + 5
    this.inEnd = end
    this.range = 0xffffffff
    this.code = ((input[at + 1] << 24) | (input[at + 2] << 16) | (input[at + 3] << 8) | input[at + 4]) >>> 0
  }

  copy(from: Uint8Array): void {
    if (this.outPos + from.length > this.out.length) throw new LzmaError('More data than announced.')
    this.out.set(from, this.outPos)
    this.outPos += from.length
  }

  private bit(probs: Uint16Array, index: number): number {
    const p = probs[index]
    const bound = (this.range >>> 11) * p
    let result: number
    if (this.code < bound) {
      this.range = bound
      probs[index] = p + ((2048 - p) >> 5)
      result = 0
    } else {
      this.range = (this.range - bound) >>> 0
      this.code = (this.code - bound) >>> 0
      probs[index] = p - (p >> 5)
      result = 1
    }
    if (this.range < 0x1000000) this.shift()
    return result
  }

  private shift(): void {
    this.range = (this.range << 8) >>> 0
    this.code = ((this.code << 8) | this.input[this.inPos++]) >>> 0
  }

  private tree(probs: Uint16Array, offset: number, bits: number): number {
    let m = 1
    for (let i = 0; i < bits; i++) m = (m << 1) | this.bit(probs, offset + m)
    return m - (1 << bits)
  }

  private reverse(probs: Uint16Array, offset: number, bits: number): number {
    let m = 1
    let symbol = 0
    for (let i = 0; i < bits; i++) {
      const b = this.bit(probs, offset + m)
      m = (m << 1) | b
      symbol |= b << i
    }
    return symbol
  }

  private direct(bits: number): number {
    let result = 0
    for (; bits > 0; bits--) {
      this.range = this.range >>> 1
      if (this.code >= this.range) {
        this.code = (this.code - this.range) >>> 0
        result = (result << 1) | 1
      } else result <<= 1
      if (this.range < 0x1000000) this.shift()
    }
    return result >>> 0
  }

  private length(probs: Uint16Array, posState: number): number {
    if (!this.bit(probs, 0)) return 2 + this.tree(probs, LEN_LOW + (posState << 3), 3)
    if (!this.bit(probs, 1)) return 10 + this.tree(probs, LEN_MID + (posState << 3), 3)
    return 18 + this.tree(probs, LEN_HIGH, 8)
  }

  private distance(length: number): number {
    const slot = this.tree(this.posSlot, Math.min(length - 2, 3) << 6, 6)
    if (slot < START_POS_MODEL) return slot
    const direct = (slot >> 1) - 1
    const base = ((2 | (slot & 1)) << direct) >>> 0
    if (slot < END_POS_MODEL) return base + this.reverse(this.posSpecial, base - slot, direct)
    return (base + this.direct(direct - 4) * 16 + this.reverse(this.posAlign, 0, 4)) >>> 0
  }

  /** One byte that is not a repetition. On pictures this is most of the work, so the range coder is written out here. */
  private readLiteral(position: number): void {
    const { input, out, rep0, state, literal: probs } = this
    const previous = position > 0 ? out[this.outPos - 1] : 0
    const base = 0x300 * (((position & ((1 << this.lp) - 1)) << this.lc) + (previous >> (8 - this.lc)))
    let { range, code, inPos } = this
    let symbol = 1
    if (state >= 7) {
      let match = out[this.outPos - rep0 - 1]
      do {
        const matchBit = (match >> 7) & 1
        match = (match << 1) & 0xff
        const index = base + ((1 + matchBit) << 8) + symbol
        const p = probs[index]
        const bound = (range >>> 11) * p
        let bit: number
        if (code < bound) { range = bound; probs[index] = p + ((2048 - p) >> 5); bit = 0 }
        else { range = (range - bound) >>> 0; code = (code - bound) >>> 0; probs[index] = p - (p >> 5); bit = 1 }
        if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | input[inPos++]) >>> 0 }
        symbol = (symbol << 1) | bit
        if (matchBit !== bit) break
      } while (symbol < 0x100)
    }
    while (symbol < 0x100) {
      const index = base + symbol
      const p = probs[index]
      const bound = (range >>> 11) * p
      if (code < bound) { range = bound; probs[index] = p + ((2048 - p) >> 5); symbol <<= 1 }
      else { range = (range - bound) >>> 0; code = (code - bound) >>> 0; probs[index] = p - (p >> 5); symbol = (symbol << 1) | 1 }
      if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | input[inPos++]) >>> 0 }
    }
    this.range = range
    this.code = code
    this.inPos = inPos
    out[this.outPos++] = symbol
    this.state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6
  }

  /** Unpacks until `limit` bytes of output exist, or an end mark comes. */
  run(limit: number): void {
    const { out } = this
    const pbMask = (1 << this.pb) - 1
    this.repeat(limit)
    while (this.outPos < limit) {
      if (this.inPos > this.inEnd + 4) throw new LzmaError('The data ends too early.')
      const position = this.outPos - this.dictStart
      const posState = position & pbMask
      const { state } = this
      if (!this.bit(this.isMatch, (state << 4) + posState)) { this.readLiteral(position); continue }
      let length: number
      if (this.bit(this.isRep, state)) {
        if (position === 0) throw new LzmaError('The data is damaged.')
        if (!this.bit(this.isRepG0, state)) {
          if (!this.bit(this.isRep0Long, (state << 4) + posState)) {
            this.state = state < 7 ? 9 : 11
            out[this.outPos] = out[this.outPos - this.rep0 - 1]
            this.outPos++
            continue
          }
        } else {
          let distance = this.rep1
          if (this.bit(this.isRepG1, state)) {
            if (!this.bit(this.isRepG2, state)) distance = this.rep2
            else { distance = this.rep3; this.rep3 = this.rep2 }
            this.rep2 = this.rep1
          }
          this.rep1 = this.rep0
          this.rep0 = distance
        }
        length = this.length(this.repLen, posState)
        this.state = state < 7 ? 8 : 11
      } else {
        this.rep3 = this.rep2
        this.rep2 = this.rep1
        this.rep1 = this.rep0
        length = this.length(this.matchLen, posState)
        this.state = state < 7 ? 7 : 10
        this.rep0 = this.distance(length)
        if (this.rep0 === 0xffffffff) { this.ended = true; return }
      }
      if (this.rep0 >= this.outPos - this.dictStart) throw new LzmaError('The data is damaged.')
      this.left = length
      this.repeat(limit)
    }
  }

  private repeat(limit: number): void {
    const { out } = this
    const end = Math.min(this.outPos + this.left, limit)
    let to = this.outPos
    let from = to - this.rep0 - 1
    this.left -= end - to
    while (to < end) out[to++] = out[from++]
    this.outPos = end
  }
}

/** The unpacked bytes, and how many of them are good: a damaged archive still shows the pages before the damage. */
export interface Unpacked {
  data: Uint8Array
  whole: number
}

async function guarded(decoder: Decoder, data: Uint8Array, work: () => Promise<void>): Promise<Unpacked> {
  try {
    await work()
  } catch (error) {
    if (!(error instanceof LzmaError)) throw error
  }
  return { data, whole: decoder.outPos }
}

export function decodeLzma(input: Uint8Array, props: Uint8Array, size: number): Promise<Unpacked> {
  const data = new Uint8Array(size)
  const decoder = new Decoder(input, data)
  return guarded(decoder, data, async () => {
    decoder.setProps(props[0])
    decoder.resetState()
    decoder.startRange(0, input.length)
    while (decoder.outPos < size && !decoder.ended) {
      decoder.run(Math.min(size, decoder.outPos + STEP))
      await pause()
    }
  })
}

/** `size` may be less than there is: then only the beginning is unpacked. */
export function decodeLzma2(input: Uint8Array, size: number): Promise<Unpacked> {
  const data = new Uint8Array(size)
  const decoder = new Decoder(input, data)
  return guarded(decoder, data, async () => {
    let at = 0
    while (at < input.length && decoder.outPos < size) {
      const control = input[at++]
      if (control === 0) break
      if (control < 0x80) {
        if (control > 2) throw new LzmaError('The data is damaged.')
        const length = ((input[at] << 8) | input[at + 1]) + 1
        at += 2
        if (control === 1) decoder.resetDictionary()
        decoder.copy(input.subarray(at, at + Math.min(length, size - decoder.outPos)))
        at += length
        continue
      }
      const unpacked = (((control & 0x1f) << 16) | (input[at] << 8) | input[at + 1]) + 1
      const packed = ((input[at + 2] << 8) | input[at + 3]) + 1
      at += 4
      const reset = (control >> 5) & 3
      if (reset === 3) decoder.resetDictionary()
      if (reset >= 2) decoder.setProps(input[at++])
      if (reset >= 1) decoder.resetState()
      decoder.startRange(at, at + packed)
      const end = Math.min(size, decoder.outPos + unpacked)
      while (decoder.outPos < end) {
        decoder.run(Math.min(end, decoder.outPos + STEP))
        await pause()
      }
      at += packed
    }
  })
}
