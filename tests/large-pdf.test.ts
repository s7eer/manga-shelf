import { describe, expect, it, vi } from 'vitest'
import { checkLargePdf, noRoomFor } from '../src/renderer/src/pdf/large-pdf'

const MB = 1024 * 1024
/** The last megabyte of a file: these words, and then so many bytes of something else. */
const ending = (words: string, behind = 0) => vi.fn(async (begin: number, end: number) => {
  const bytes = new Uint8Array(end - begin + 1)
  bytes.set(new TextEncoder().encode(words), bytes.length - words.length - behind)
  return bytes
})

describe('a large PDF', () => {
  it('with its end is opened, also when something stands behind it', async () => {
    const whole = ending('trailer\n<< /Size 6 >>\nstartxref\n123456\n%%EOF')
    await checkLargePdf(900 * MB, whole)
    expect(whole).toHaveBeenCalledWith(899 * MB, 900 * MB - 1)
    await checkLargePdf(900 * MB, ending('startxref\n1\n%%EOF', 40_000))
  })
  it('without its end is not searched through', async () => {
    await expect(checkLargePdf(300 * MB, ending(''))).rejects.toThrow('This PDF is not complete: its end is missing. Download it again.')
  })
  it('of a common size is left to pdf.js, which can still find the pages of a damaged one', async () => {
    const read = ending('')
    await checkLargePdf(64 * MB, read)
    expect(read).not.toHaveBeenCalled()
  })
  it('for which there is no room is said to be too large', async () => {
    await expect(checkLargePdf(9 * 1024 * MB, ending(''))).rejects.toThrow('too large')
    expect(noRoomFor(new RangeError('Array buffer allocation failed'))?.message).toBe('This PDF is too large for this PC.')
    expect(noRoomFor(new Error('Invalid PDF structure.'))).toBeNull()
  })
})
