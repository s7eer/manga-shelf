import { resolve } from 'node:path'

/** Parse a single "bytes=a-b" / "bytes=-n" range. null = not satisfiable. */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  let start = match[1] !== '' ? Number(match[1]) : NaN
  let end = match[2] !== '' ? Number(match[2]) : NaN
  if (match[1] === '' && match[2] !== '') {
    // Suffix range: last N bytes.
    start = Math.max(0, size - Number(match[2]))
    end = size - 1
  }
  if (Number.isNaN(end)) end = size - 1
  end = Math.min(end, size - 1)
  if (Number.isNaN(start) || start > end || start >= size) return null
  return { start, end }
}

/**
 * Decode the path segment of a manga:// URL into an absolute, normalised path, or
 * null when it is unsafe: NUL bytes, device or \\?\ paths, or anything not absolute.
 * Callers still apply the allowed-roots check to the result.
 */
export function decodePath(encoded: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(encoded)
  } catch {
    return null
  }
  if (!decoded || decoded.includes('\0') || /^[\\/]{2}[?.][\\/]/.test(decoded)) return null
  if (!/^[A-Za-z]:[\\/]/.test(decoded) && !/^[\\/]{2}[^\\/]/.test(decoded) && !decoded.startsWith('/')) return null
  return resolve(decoded)
}
