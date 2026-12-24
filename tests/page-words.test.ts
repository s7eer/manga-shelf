/** The picture of a page that cannot be had: a person is told so in the app's words, never in the browser's own. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The window's code, by names the type checker does not follow: it is checked with the window's own settings.
const [image, menu] = ['../src/renderer/src/translate/page-image', '../src/renderer/src/reader/page-picture']
interface Reader { sourceUrl: string; pageCount: number; webImages: string[] }
beforeEach(() => { vi.stubGlobal('window', globalThis) })
afterEach(() => { vi.unstubAllGlobals() })
const { openPage } = await import(image) as { openPage(reader: Reader, page: number): Promise<unknown> }
const { wholePage, compose } = await import(menu) as Record<'wholePage' | 'compose', (what: unknown) => Promise<unknown>>

const reader: Reader = { sourceUrl: 'https://a.test/chapter-1', pageCount: 2, webImages: ['https://a.test/1.jpg', 'https://a.test/2.jpg'] }
const piece = { reader, page: 2, from: 0, to: 1, enhanced: false }
/** A page of a site is answered before the site has said anything: that it does not come shows only while it is read. */
const breaksOff = (): Response => new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('Failed to fetch')) }))
const answers: [string, () => Promise<Response>][] = [
  ['does not come', async () => breaksOff()],
  ['is not there', async () => new Response('gone', { status: 404 })],
  ['is not even answered for', async () => { throw new TypeError('Failed to fetch') }],
  ['cannot be opened', async () => new Response('no picture')]
]

describe.each(answers)('a page that %s', (_name, answer) => {
  beforeEach(() => {
    vi.stubGlobal('fetch', answer)
    vi.stubGlobal('createImageBitmap', async () => { throw new DOMException('The source image could not be decoded.', 'InvalidStateError') })
  })
  it('is named when it was to be translated', () => expect(openPage(reader, 2)).rejects.toThrow(/^Page 2 could not be loaded\.$/))
  it('says so when it was to be copied', () => expect(compose([piece])).rejects.toThrow(/^This page could not be loaded\.$/))
})

it('a page to save says so as well when it does not come', async () => {
  vi.stubGlobal('fetch', async () => breaksOff())
  await expect(wholePage(piece)).rejects.toThrow(/^This page could not be loaded\.$/)
})
