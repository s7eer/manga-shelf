import { createReadStream, promises as fsp } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import { COVER_NAME } from './covers'
import { ENHANCE_FILE } from './enhance-cache'
import { removeIfBlank } from './flushed'
import { IMAGE_FILE, PAGED_FILE } from '../shared/scan-rules'
import { LookupError } from './lookup'
import { bookPicture } from './novel/files'
import { archivePages, pageAlone } from './pages'
import { openEntryStream } from './zip'
import { decodePath, parseRange } from './safe-path'

export const SCHEME = 'manga'

/** Must run before app 'ready'. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    }
  ])
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, X-File-Stamp'
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.jpe': 'image/jpeg',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.map': 'application/json'
}

export interface ProtocolOptions {
  /** Directory of the built renderer, served at manga://app/ (production only). */
  rendererDir: string
  thumbnailDir: string
  /** Custom volume covers, served at manga://cover/<name>. */
  coverDir: string
  /** Enhanced reader pages, served at manga://enhanced/<name>. */
  enhanceDir?: string
  contentSecurityPolicy: string
  /** Only files under these roots may be served. */
  isAllowedFile(path: string): boolean
  /**
   * One remote image for the manga://web/ host. Absent = the host is off. Sites are only asked for URLs whose
   * hostname ends with one of webImageHosts (`mayAsk`); for any other, a picture that is kept already is given, or null.
   * `ahead`: nobody waits for it.
   */
  fetchWebImage?: (url: string, options: { width: number; mayAsk: boolean; ahead: boolean }) => Promise<Response | null>
  webImageHosts?: () => string[]
}

/**
 * The worker that reads PDFs is the only file of the app that may run WebAssembly: the pictures of many scanners are opened
 * with it. The window itself may not.
 */
const PDF_WORKER = /^assets\/pdf\.worker[\w.-]*\.mjs$/
const policyFor = (file: string, policy: string): string =>
  (PDF_WORKER.test(file) ? policy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'") : policy)

const isInside = (root: string, path: string) => {
  const base = resolve(root)
  const full = resolve(path)
  return full === base || full.startsWith(base.endsWith(sep) ? base : base + sep)
}

/** True when the URL is http(s) and its hostname matches an allowed suffix. */
function isAllowedWebUrl(url: string, hostSuffixes: string[]): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    const host = parsed.hostname
    return hostSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
  } catch {
    return false
  }
}

const toWeb = (stream: NodeJS.ReadableStream) => Readable.toWeb(stream as Readable) as ReadableStream<Uint8Array>

/** Serve one page of an archive: manga://zip/<encoded archive path>/<page index>. */
async function serveZipEntry(request: Request, archive: string, index: number): Promise<Response> {
  let entries
  try {
    entries = await archivePages(archive)
  } catch {
    return new Response('Unreadable archive', { status: 404, headers: CORS })
  }
  const entry = entries[index]
  if (!entry) return new Response('Not found', { status: 404, headers: CORS })
  const headers: Record<string, string> = {
    ...CORS,
    'Content-Type': MIME[extname(entry.name).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache'
  }
  const head = request.method === 'HEAD'
  try {
    // Stored entries are plain byte ranges of the archive, so they support Range requests.
    // Deflated entries are always sent whole (200), which is valid for a Range request too.
    const range = request.headers.get('Range')
    if (entry.method === 0) {
      headers['Accept-Ranges'] = 'bytes'
      if (range) {
        const span = parseRange(range, entry.size)
        if (!span) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${entry.size}` } })
        headers['Content-Range'] = `bytes ${span.start}-${span.end}/${entry.size}`
        headers['Content-Length'] = String(span.end - span.start + 1)
        return new Response(head ? null : toWeb(await openEntryStream(archive, entry, span)), { status: 206, headers })
      }
      headers['Content-Length'] = String(entry.size)
    }
    return new Response(head ? null : toWeb(await openEntryStream(archive, entry)), { status: 200, headers })
  } catch {
    return new Response('Unreadable entry', { status: 404, headers: CORS })
  }
}

async function servePageAlone(archive: string, index: number): Promise<Response> {
  const page = await pageAlone(archive, index).catch(() => null)
  if (!page) return new Response('Not found', { status: 404, headers: CORS })
  const headers = { ...CORS, 'Content-Type': MIME[extname(page.name).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }
  return new Response(new Uint8Array(page.bytes), { status: 200, headers })
}

/** Serve one picture that lies inside a book. */
async function serveBookPicture(request: Request, book: string, encoded: string): Promise<Response> {
  try {
    const name = decodeURIComponent(encoded)
    const picture = await bookPicture(book, name)
    if (!picture) return new Response('Not found', { status: 404, headers: CORS })
    const headers = { ...CORS, 'Content-Type': MIME[extname(name).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': String(picture.size), 'Cache-Control': 'no-cache' }
    if (request.method !== 'HEAD') return new Response(toWeb(picture.stream), { status: 200, headers })
    picture.stream.destroy()
    return new Response(null, { status: 200, headers })
  } catch {
    return new Response('Unreadable book', { status: 404, headers: CORS })
  }
}

/** Serve a file with HTTP Range support (206 + Content-Range) using a bounded read stream. */
export async function serveFile(request: Request, path: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
  let size: number
  let written: number
  try {
    const stat = await fsp.stat(path)
    if (!stat.isFile()) return new Response('Not found', { status: 404, headers: CORS })
    size = stat.size
    written = stat.mtimeMs
  } catch {
    return new Response('Not found', { status: 404, headers: CORS })
  }
  const headers: Record<string, string> = {
    ...CORS,
    'Accept-Ranges': 'bytes',
    'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': extname(path).toLowerCase() === '.pdf' ? 'no-store' : 'no-cache',
    // Another file under the same name, or the same one written further: a page that could not be shown is drawn again (pdf/pictures.ts).
    'X-File-Stamp': `${size}-${written}`,
    ...extraHeaders
  }
  const range = request.headers.get('Range')
  const head = request.method === 'HEAD'

  if (range) {
    const span = parseRange(range, size)
    if (!span) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    const { start, end } = span
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    headers['Content-Length'] = String(end - start + 1)
    const body = head ? null : toWeb(createReadStream(path, { start, end }))
    return new Response(body, { status: 206, headers })
  }

  headers['Content-Length'] = String(size)
  return new Response(head ? null : toWeb(createReadStream(path)), { status: 200, headers })
}

/** A cover or a small picture of the app's own. One that a power cut left as zeros is not there: the window makes it again, or shows page 1 in its place. */
const serveOwnPicture = async (request: Request, path: string): Promise<Response> =>
  (await removeIfBlank(path) ? new Response('Not found', { status: 404, headers: CORS }) : serveFile(request, path))

export function installProtocol(options: ProtocolOptions): void {
  protocol.handle(SCHEME, async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: CORS })
    const url = new URL(request.url)

    if (url.host === 'file') {
      // manga://file/<encodeURIComponent(absolute path)>
      let path: string
      try {
        path = resolve(decodeURIComponent(url.pathname.slice(1)))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (extname(path).toLowerCase() !== '.pdf' || !options.isAllowedFile(path)) {
        return new Response('Forbidden', { status: 403, headers: CORS })
      }
      return serveFile(request, path)
    }

    if (url.host === 'zip') {
      // manga://zip/<encodeURIComponent(archive path)>/<page index>; "?alone" gives a page of a packed archive without unpacking the rest.
      const match = /^\/([^/]+)\/(\d{1,7})$/.exec(url.pathname)
      const archive = match ? decodePath(match[1]) : null
      if (!match || !archive) return new Response('Bad path', { status: 400, headers: CORS })
      if (!PAGED_FILE.test(archive) || !options.isAllowedFile(archive)) {
        return new Response('Forbidden', { status: 403, headers: CORS })
      }
      return url.search === '?alone' ? servePageAlone(archive, Number(match[2])) : serveZipEntry(request, archive, Number(match[2]))
    }

    if (url.host === 'img') {
      // manga://img/<encodeURIComponent(image path)>
      const match = /^\/([^/]+)$/.exec(url.pathname)
      const path = match ? decodePath(match[1]) : null
      if (!path) return new Response('Bad path', { status: 400, headers: CORS })
      if (!IMAGE_FILE.test(path) || !options.isAllowedFile(path)) return new Response('Forbidden', { status: 403, headers: CORS })
      return serveFile(request, path)
    }

    if (url.host === 'novel') {
      // manga://novel/<encodeURIComponent(book path)>/<encodeURIComponent(name inside the book)> — only pictures of EPUB files.
      const match = /^\/([^/]+)\/([^/]+)$/.exec(url.pathname)
      const book = match ? decodePath(match[1]) : null
      if (!match || !book) return new Response('Bad path', { status: 400, headers: CORS })
      if (!/\.epub$/i.test(book) || !options.isAllowedFile(book)) return new Response('Forbidden', { status: 403, headers: CORS })
      return serveBookPicture(request, book, match[2])
    }

    if (url.host === 'thumb') {
      let name: string
      try {
        name = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (!/^[A-Za-z0-9_.-]+\.webp$/.test(name)) return new Response('Bad name', { status: 400, headers: CORS })
      return serveOwnPicture(request, join(options.thumbnailDir, name))
    }

    if (url.host === 'cover') {
      let name: string
      try {
        name = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (!COVER_NAME.test(name)) return new Response('Bad name', { status: 400, headers: CORS })
      return serveOwnPicture(request, join(options.coverDir, name))
    }

    if (url.host === 'enhanced') {
      // manga://enhanced/<40 hex>.jpg — names only, so nothing outside the cache folder can be reached.
      let name: string
      try {
        name = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (!options.enhanceDir || !ENHANCE_FILE.test(name)) return new Response('Bad name', { status: 400, headers: CORS })
      return serveFile(request, join(options.enhanceDir, name))
    }

    if (url.host === 'web') {
      // manga://web/<encodeURIComponent(remote image url)>[?w=<width it is shown at>][?ahead] — proxies one image
      // from a web source through the main process, so the renderer never talks to the site.
      let target: string
      try {
        target = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      const width = /^\d{2,4}$/.test(url.searchParams.get('w') ?? '') ? Number(url.searchParams.get('w')) : 0
      const mayAsk = isAllowedWebUrl(target, options.webImageHosts?.() ?? [])
      if (!options.fetchWebImage || request.method === 'HEAD') return new Response('Forbidden', { status: 403, headers: CORS })
      try {
        const upstream = await options.fetchWebImage(target, { width, mayAsk, ahead: url.searchParams.has('ahead') })
        if (!upstream) return new Response('Forbidden', { status: 403, headers: CORS })
        if (!upstream.ok) return new Response('Upstream error', { status: 502, headers: CORS })
        const length = upstream.headers.get('content-length')
        const headers: Record<string, string> = {
          ...CORS,
          'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
          ...(length ? { 'Content-Length': length } : {}),
          // An address on a site never gets another picture: the window may show it again without asking.
          'Cache-Control': upstream.headers.get('cache-control') ?? 'max-age=31536000, immutable'
        }
        return new Response(upstream.body, { status: 200, headers })
      } catch (error) {
        const isPause = url.searchParams.has('ahead') && error instanceof LookupError && error.code === 'rate-limited'
        return new Response('Fetch failed', { status: isPause ? 429 : 502, headers: CORS })
      }
    }

    if (url.host === 'app') {
      let relative: string
      try {
        relative = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      } catch {
        return new Response('Bad path', { status: 400 })
      }
      if (!relative) relative = 'index.html'
      const path = join(options.rendererDir, relative)
      if (!isInside(options.rendererDir, path)) return new Response('Forbidden', { status: 403 })
      return serveFile(request, path, { 'Content-Security-Policy': policyFor(relative, options.contentSecurityPolicy) })
    }

    return new Response('Not found', { status: 404, headers: CORS })
  })
}

export const fileUrl = (path: string): string => `${SCHEME}://file/${encodeURIComponent(path)}`
