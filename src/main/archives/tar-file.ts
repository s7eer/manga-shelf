import type { FileHandle } from 'node:fs/promises'
import { ZipError } from '../zip'
import { readAt, type PackedFile } from './read-at'

/**
 * Reads a tar archive (CBT): a header of 512 bytes before every file, and the
 * file as it is. So its pages can be read straight from it.
 */
export interface TarFile extends PackedFile {
  data: number
}

const BLOCK = 512
const MAX_FILES = 20_000

const text = (block: Buffer, at: number, length: number): string => block.subarray(at, at + length).toString('utf8').replace(/\0.*$/s, '')

/** A size is written in octal letters, or as a number when it is very large. */
function sizeOf(block: Buffer): number {
  if (block[124] & 0x80) return Number(block.readBigUInt64BE(128))
  return parseInt(text(block, 124, 12).trim() || '0', 8)
}

/** The sum in every header: all its bytes, with the sum itself counted as spaces. */
export function isTarHeader(block: Buffer): boolean {
  if (block.length < BLOCK) return false
  let sum = 0
  for (let at = 0; at < BLOCK; at++) sum += at >= 148 && at < 156 ? 32 : block[at]
  return sum > 256 && parseInt(text(block, 148, 8).trim(), 8) === sum
}

export async function readTar(file: FileHandle): Promise<TarFile[]> {
  const { size: end } = await file.stat()
  const files: TarFile[] = []
  /** A name that did not fit into the header stands before it, in an entry of its own. */
  let longName: string | null = null
  for (let at = 0, entries = 0; at + BLOCK <= end; entries++) {
    const block = await readAt(file, at, BLOCK)
    if (!block[0] && !longName) break
    if (!isTarHeader(block)) {
      // Damaged further on: what came before can still be read.
      if (files.length) break
      throw new ZipError('This archive is damaged. Download it again.')
    }
    if (entries > MAX_FILES) throw new ZipError('This archive holds too many files to be a chapter.')
    const size = sizeOf(block)
    const data = at + BLOCK
    const type = String.fromCharCode(block[156])
    if (!Number.isSafeInteger(size) || size < 0) break
    if ((type === 'x' || type === 'L') && size < 1024 * 1024) {
      const extra = (await readAt(file, data, size)).toString('utf8')
      longName = type === 'L' ? extra.replace(/\0.*$/s, '') : /(?:^|\n)\d+ path=([^\n]*)/.exec(extra)?.[1] ?? null
    } else {
      const prefix = text(block, 257, 5) === 'ustar' ? text(block, 345, 155) : ''
      const name = longName ?? (prefix ? `${prefix}/${text(block, 0, 100)}` : text(block, 0, 100))
      // Only plain files: links and folders have nothing to show.
      if ((type === '0' || type === '\0') && data + size <= end) files.push({ name: name.replace(/\\/g, '/'), size, data })
      longName = null
    }
    at = data + Math.ceil(size / BLOCK) * BLOCK
  }
  return files
}
