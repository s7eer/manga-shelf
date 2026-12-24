/** Covers that come enormous, in a kind only the window can open: it makes a small copy of each for the next visit. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('small copies of enormous covers are made when the covers have come to rest, one after another and each only once', async () => {
  let open = 0, most = 0
  const kept: string[] = []
  vi.stubGlobal('mangaShelf', { keepSmallerPicture: (url: string, width: number) => { kept.push(`${url} ${width}`) } })
  vi.stubGlobal('fetch', async () => new Response('a picture'))
  vi.stubGlobal('createImageBitmap', async () => {
    most = Math.max(most, ++open)
    await new Promise((resolve) => setTimeout(resolve, 5))
    open--
    return { width: 480, height: 700 }
  })
  vi.stubGlobal('OffscreenCanvas', class {
    getContext = () => ({ transferFromImageBitmap: () => {} })
    convertToBlob = async () => new Blob(['small'])
  })
  // By a name the type checker does not follow: the window's code is checked with the window's own settings.
  const component = '../src/renderer/src/components/SitePicture'
  const { SitePicture } = await import(component) as { SitePicture(props: { url: string }): { props: { onLoad(event: unknown): void } } }
  const arrives = (url: string, naturalWidth: number): void => SitePicture({ url }).props.onLoad({ currentTarget: { naturalWidth } })
  const covers = Array.from({ length: 6 }, (_, n) => `https://a.test/${n}.webp`)
  for (const url of covers) { arrives(url, 3600); await vi.advanceTimersByTimeAsync(2000) }
  expect(most).toBe(0)
  arrives(covers[0], 3600)
  arrives('https://a.test/fits.webp', 700)
  await vi.advanceTimersByTimeAsync(5000)
  expect(kept).toEqual(covers.map((url) => `${url} 480`))
  expect(most).toBe(1)
})
