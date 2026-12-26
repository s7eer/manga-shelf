/**
 * A PDF says at its end where everything in it lies. When that is missing, pdf.js goes through the whole file: 4 seconds for
 * 60 MB, 40 for 200 MB, and with a download that is still full of zeros until the window has no memory left and dies.
 */
const SEARCHED_BYTES = 64 * 1024 * 1024
/** For a larger one there is no room: pdf.js wants as much as the file has. */
const MOST_BYTES = 8 * 1024 ** 3
/** So much of the end is looked at. Some programs put something behind the last word. */
const END_BYTES = 1024 * 1024

/** Throws, in words for the reader, when a large PDF cannot be opened. `piece` reads from one byte to another. */
export async function checkLargePdf(total: number, piece: (begin: number, endInclusive: number) => Promise<Uint8Array>): Promise<void> {
  if (total > MOST_BYTES) throw new Error('This PDF is too large to open (more than 8 GB).')
  if (total <= SEARCHED_BYTES) return
  const end = new TextDecoder('latin1').decode(await piece(total - END_BYTES, total - 1))
  if (!end.includes('startxref')) throw new Error('This PDF is not complete: its end is missing. Download it again.')
}

/** A PC with little memory has no room for one that others can open. */
export const noRoomFor = (error: unknown): Error | null =>
  (error instanceof Error && /array buffer allocation|invalid (?:typed )?array length|out of memory/i.test(error.message) ? new Error('This PDF is too large for this PC.') : null)
