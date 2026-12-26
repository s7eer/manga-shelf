/** How often and how large a page of a PDF is painted: in the size of its box, or twice as large and then halved, and seldom two times. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/pdf/page-canvas', () => ({
  pageCanvas: (width: number, height: number) => ({ canvas: { width: Math.round(width), height: Math.round(height) }, context: { drawImage: vi.fn() } })
}))

interface Drawn { width: number; height: number }
interface Module { drawPdfPage(url: string, page: unknown, dots: Drawn, piece: { index: number; of: number }, maxEdge: number): Promise<Drawn> }
// By a name the type checker does not follow: the window's code is checked with the window's own settings.
const module = '../src/renderer/src/pdf/pdf-page'
let drawPdfPage: Module['drawPdfPage']
beforeEach(async () => { vi.resetModules(); ({ drawPdfPage } = await import(module) as Module) })

/** A page of so many points with a picture on it, as pdf.js hands them out. */
function pageOf(width: number, height: number, picture: Drawn | null) {
  const painted: string[] = []
  return {
    painted,
    getViewport: ({ scale }: { scale: number }) => ({ width: width * scale, height: height * scale }),
    render: ({ canvas }: { canvas: Drawn }) => { painted.push(`${canvas.width}x${canvas.height}`); return { promise: Promise.resolve() } },
    objs: new Map(picture ? [['img', picture]] : [])
  }
}
const whole = { index: 0, of: 1 }
const box = { width: 700, height: 1011 }
const manga = () => pageOf(1800, 2600, { width: 1800, height: 2600 })
/** A4 with 300 dots per inch. */
const sheet = () => pageOf(595, 842, { width: 2480, height: 3509 })

describe('a page of a PDF', () => {
  it('whose scan is more than twice as large as its box is painted at twice the size, once, also the first of a document', async () => {
    for (const url of ['a', 'a', 'b']) {
      const page = manga()
      expect(await drawPdfPage(url, page, box, whole, 4096)).toMatchObject(box)
      expect(page.painted).toEqual(['1400x2022'])
    }
  })

  it('whose scan is up to twice as large is painted straight away', async () => {
    const page = manga()
    expect(await drawPdfPage('a', page, { width: 1000, height: 1444 }, whole, 4096)).toMatchObject({ width: 1000, height: 1444 })
    expect(page.painted).toEqual(['1000x1444'])
  })

  it('with finer dots than the ones before is painted again, and the next ones are known', async () => {
    const pages = [sheet(), sheet(), sheet()]
    for (const [index, url] of ['a', 'a', 'b'].entries()) expect(await drawPdfPage(url, pages[index], box, whole, 4096)).toMatchObject(box)
    expect(pages.map((page) => page.painted)).toEqual([['700x1011', '1400x2022'], ['1400x2022'], ['1400x2022']])
  })

  it('without a scan is painted once, and does not make the next one forgotten', async () => {
    const words = pageOf(595, 842, null), next = sheet()
    for (const page of [sheet(), words, next]) await drawPdfPage('a', page, box, whole, 4096)
    expect([words.painted, next.painted]).toEqual([['1400x2022'], ['1400x2022']])
  })

  it('that is a piece of a long one is painted straight away', async () => {
    const long = pageOf(800, 14_000, { width: 800, height: 14_000 })
    await drawPdfPage('b', long, { width: 300, height: 5250 }, { index: 1, of: 2 }, 4096)
    expect(long.painted).toEqual(['300x2625'])
  })
})
