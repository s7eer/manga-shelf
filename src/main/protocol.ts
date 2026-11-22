import { createReadStream, promises as fsp } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import { COVER_NAME } from './covers'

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
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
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
  contentSecurityPolicy: string
  /** Only files under these roots may be served. */
  isAllowedFile(path: string): boolean
}

const isInside = (root: string, path: string) => {
  const base = resolve(root)
  const full = resolve(path)
  return full === base || full.startsWith(base.endsWith(sep) ? base : base + sep)
}

const toWeb = (stream: NodeJS.ReadableStream) => Readable.toWeb(stream as Readable) as ReadableStream<Uint8Array>

/** Serve a file with HTTP Range support (206 + Content-Range) using a bounded read stream. */
export async function serveFile(request: Request, path: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
  let size: number
  try {
    const stat = await fsp.stat(path)
    if (!stat.isFile()) return new Response('Not found', { status: 404, headers: CORS })
    size = stat.size
  } catch {
    return new Response('Not found', { status: 404, headers: CORS })
  }
  const headers: Record<string, string> = {
    ...CORS,
    'Accept-Ranges': 'bytes',
    'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': extname(path).toLowerCase() === '.pdf' ? 'no-store' : 'no-cache',
    ...extraHeaders
  }
  const range = request.headers.get('Range')
  const head = request.method === 'HEAD'

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    let start = match && match[1] !== '' ? Number(match[1]) : NaN
    let end = match && match[2] !== '' ? Number(match[2]) : NaN
    if (match && match[1] === '' && match[2] !== '') {
      // Suffix range: last N bytes.
      start = Math.max(0, size - Number(match[2]))
      end = size - 1
    }
    if (Number.isNaN(end)) end = size - 1
    end = Math.min(end, size - 1)
    if (!match || Number.isNaN(start) || start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    headers['Content-Length'] = String(end - start + 1)
    const body = head ? null : toWeb(createReadStream(path, { start, end }))
    return new Response(body, { status: 206, headers })
  }

  headers['Content-Length'] = String(size)
  return new Response(head ? null : toWeb(createReadStream(path)), { status: 200, headers })
}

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

    if (url.host === 'thumb') {
      let name: string
      try {
        name = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (!/^[A-Za-z0-9_.-]+\.webp$/.test(name)) return new Response('Bad name', { status: 400, headers: CORS })
      return serveFile(request, join(options.thumbnailDir, name))
    }

    if (url.host === 'cover') {
      let name: string
      try {
        name = decodeURIComponent(url.pathname.slice(1))
      } catch {
        return new Response('Bad path', { status: 400, headers: CORS })
      }
      if (!COVER_NAME.test(name)) return new Response('Bad name', { status: 400, headers: CORS })
      return serveFile(request, join(options.coverDir, name))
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
      return serveFile(request, path, { 'Content-Security-Policy': options.contentSecurityPolicy })
    }

    return new Response('Not found', { status: 404, headers: CORS })
  })
}

export const fileUrl = (path: string): string => `${SCHEME}://file/${encodeURIComponent(path)}`
