/** The queue that draws pages: what is drawn ahead can be dropped at any moment, and the page on the screen still comes. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { drawn } = vi.hoisted(() => ({ drawn: [] as { page: number; finish(): void }[] }))
class Canvas { width = 10; height = 10; isConnected = false; dataset = {} }
vi.mock('../src/renderer/src/state/light', () => ({ isLight: () => false }))
vi.mock('../src/renderer/src/pdf/pdf-page', () => ({ drawPdfPage: vi.fn(), forgetScans: vi.fn() }))
vi.mock('../src/renderer/src/pdf/documents', () => ({ documentPool: { recycleLargeDocuments: vi.fn(), cleanupAll: vi.fn() }, setPageRendererIdleProbe: vi.fn() }))
vi.mock('../src/renderer/src/pdf/sources', () => ({
  isImageSource: () => true, setImageSourceEvictListener: vi.fn(),
  renderImagePage: (_url: string, page: number) => new Promise((resolve) => { drawn.push({ page, finish: () => resolve(new Canvas()) }) })
}))

interface Renderer {
  render(url: string, page: number, dots: { width: number; height: number }, options?: { prefetch?: boolean; priority?: number }): Promise<Canvas>
  dropPrefetch(): void
  clear(): void
  stats(): { queued: number; running: number }
  peekAny(url: string, page: number): Canvas | undefined
}
// By a name the type checker does not follow: the window's code is checked with the window's own settings.
const module = '../src/renderer/src/pdf/renderer'
let renderer: Renderer
const size = { width: 700, height: 1000 }
const tick = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })
const finishAll = async (): Promise<void> => { while (drawn.length) { drawn.shift()!.finish(); await tick() } }

beforeEach(async () => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('HTMLCanvasElement', Canvas)
  ;({ pageRenderer: renderer } = await import(module) as { pageRenderer: Renderer })
})
afterEach(async () => { await finishAll(); renderer.clear(); vi.unstubAllGlobals() })

it('a page that is asked for in the moment its picture for later is dropped is drawn all the same', async () => {
  // Two are being drawn, so the first pages of the next chapter wait in the line.
  for (const page of [8, 9]) void renderer.render('a', page, size)
  const ahead = [1, 2].map((page) => renderer.render('b', page, size, { prefetch: true, priority: 3 }).catch(() => 'dropped'))
  renderer.dropPrefetch()
  const shown = [1, 2].map((page) => renderer.render('b', page, size))
  expect(await Promise.all(ahead)).toEqual(['dropped', 'dropped'])
  // Asked for once more, it is the same picture that is waited for, not another one.
  const again = renderer.render('b', 1, size)
  await finishAll()
  expect(await Promise.all(shown)).toEqual([expect.any(Canvas), expect.any(Canvas)])
  expect(await again).toBe(await shown[0])
})

it('what is on the screen is never dropped, also when it was begun for later', async () => {
  for (const page of [8, 9]) void renderer.render('a', page, size)
  const ahead = renderer.render('c', 1, size, { prefetch: true })
  const shown = renderer.render('c', 1, size)
  renderer.dropPrefetch()
  await finishAll()
  expect(await shown).toBe(await ahead)
  expect(renderer.stats()).toMatchObject({ queued: 0, running: 0 })
})

it('offers a cached picture of a page drawn before it was turned while it is drawn anew', async () => {
  void renderer.render('turn-cache', 1, size)
  await finishAll()
  const TURNS = '../src/renderer/src/state/page-turns'
  const { pageTurns } = await import(TURNS) as { pageTurns: { choose(url: string, turned: string, work: string | null): void } }
  pageTurns.choose('turn-cache', '10', null)
  expect(renderer.peekAny('turn-cache', 1)).toBeInstanceOf(Canvas)
})
