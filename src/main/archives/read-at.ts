import type { FileHandle } from 'node:fs/promises'

/** Up to `length` bytes from a place in a file; fewer only at its end. */
export async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const { bytesRead } = await file.read(buffer, done, length - done, position + done)
    if (!bytesRead) break
    done += bytesRead
  }
  return done === length ? buffer : buffer.subarray(0, done)
}

/** A file inside an archive, as its headers describe it. */
export interface PackedFile {
  /** Path inside the archive, with forward slashes. */
  name: string
  /** Unpacked size. */
  size: number
}
