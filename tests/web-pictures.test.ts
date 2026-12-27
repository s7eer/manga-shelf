/** The line for pictures of sites: who comes first, what happens when a site is silent or stops half way, what is shared. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LookupError } from '../src/main/lookup'
import type { StoredPicture } from '../src/main/picture-store'
import { SourceService } from '../src/main/sources/service'
import { NoPicture, RANK, WebPictures, type WebPicturesOptions } from '../src/main/web-pictures'
import { jpeg } from './picture-bytes'

/** A site that answers only when the test says so. */
class Site {
  readonly asked: Asked[] = []
  open: WebPicturesOptions['open'] = (url, { signal, headers }) => new Promise((resolve, reject) => {
    this.asked.push(new Asked(url, headers, signal, resolve, reject))
  })
  /** The addresses asked for so far, without the site's name. */
  get paths(): string[] { return this.asked.map(({ url }) => url.replace('https://a.test/', '')) }
  last(path: string): Asked { return this.asked.filter(({ url }) => url.endsWith(`/${path}`)).pop()! }
}

class Asked {
  stopped = false
  private body?: ReadableStreamDefaultController<Uint8Array>
  constructor(readonly url: string, readonly headers: Record<string, string>, signal: AbortSignal, private readonly resolve: (response: Response) => void, private readonly reject: (error: unknown) => void) {
    signal.addEventListener('abort', () => {
      this.stopped = true
      const error = new DOMException('stopped', 'AbortError')
      reject(error)
      try { this.body?.error(error) } catch { /* it had ended */ }
    })
  }
  answer(headers: Record<string, string> = {}, status = 200): this {
    this.resolve(new Response(new ReadableStream<Uint8Array>({ start: (controller) => { this.body = controller } }), { status, headers }))
    return this
  }
  send(bytes: Uint8Array): this { this.body!.enqueue(bytes); return this }
  end(): void { this.body!.close() }
  breaks(): void { this.body!.error(new TypeError('net::ERR_CONNECTION_RESET')) }
  fails(message: string): void { this.reject(new TypeError(message)) }
  /** The whole picture at once. */
  async gives(bytes: Uint8Array, headers: Record<string, string> = {}): Promise<void> {
    this.answer({ 'content-length': String(bytes.length), ...headers })
    await settle()
    this.send(bytes).end()
    await settle()
  }
}

/** Let everything that is ready happen, without any time passing. */
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const at = (path: string): string => `https://a.test/${path}`

/** Reads a response as a window does. */
function watch(response: Response | null) {
  const seen = { size: 0, bytes: [] as number[], done: false, failed: false }
  const reader = response!.body!.getReader()
  const read = async (): Promise<void> => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) { seen.done = true; return }
      seen.size += value.length
      seen.bytes.push(...value)
    }
  }
  void read().catch(() => { seen.failed = true })
  return { seen, leave: () => reader.cancel().catch(() => {}) }
}

let site: Site
let kept: Map<string, StoredPicture>
let sizes: string[]
const make = (more: Partial<WebPicturesOptions> = {}): WebPictures => new WebPictures({
  open: site.open,
  store: {
    read: async (name) => kept.get(name) ?? null,
    head: async (name, length) => kept.get(name)?.bytes.subarray(0, length) ?? null,
    write: async (name, bytes) => { kept.set(name, { bytes, contentType: 'image/jpeg' }) }
  },
  onSize: ({ url, width, height }) => sizes.push(`${url.replace('https://a.test/', '')} ${width}x${height}`),
  ...more
})

beforeEach(() => {
  vi.useFakeTimers()
  site = new Site()
  kept = new Map()
  sizes = []
})
afterEach(() => { vi.useRealTimers() })

describe('one picture for everybody who wants it', () => {
  it('is asked for once, handed over while it arrives, and kept', async () => {
    const pictures = make()
    const picture = jpeg(800, 1200, 40_000)
    const page = watch(await pictures.response(at('1.jpg')))
    const enlarger = pictures.bytes(at('1.jpg'))
    await settle()
    expect(site.paths).toEqual(['1.jpg'])
    site.last('1.jpg').answer({ 'content-length': '40000' })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 15_000))
    await settle()
    expect(page.seen.size).toBe(15_000)
    // Someone who comes later gets the beginning at once.
    const late = watch(await pictures.response(at('1.jpg')))
    await settle()
    expect(late.seen.size).toBe(15_000)
    site.last('1.jpg').send(picture.subarray(15_000)).end()
    await settle()
    expect(page.seen.done && late.seen.done).toBe(true)
    expect(Uint8Array.from(late.seen.bytes)).toEqual(picture)
    expect((await enlarger).bytes).toEqual(picture)
    // The next visit asks nobody.
    const again = watch(await pictures.response(at('1.jpg')))
    await settle()
    expect(again.seen.size).toBe(40_000)
    expect(site.asked).toHaveLength(1)
  })

  it('goes under one name when its address changes', async () => {
    const pictures = make({ nameOf: (url) => url.replace(/token-\d+/, '') })
    const first = pictures.bytes(at('token-1/5.jpg'))
    await settle()
    await site.last('token-1/5.jpg').gives(jpeg(10, 10, 100))
    await first
    await pictures.bytes(at('token-2/5.jpg'))
    expect(site.asked).toHaveLength(1)
  })

  it('is not asked for again by someone who comes while it is being put on the disk', async () => {
    let written = (): void => {}
    const pictures = make({ store: { read: async (name) => kept.get(name) ?? null, head: async () => null, write: (name, bytes) => new Promise((resolve) => { written = () => { kept.set(name, { bytes, contentType: 'image/jpeg' }); resolve() } }) } })
    watch(await pictures.response(at('1.jpg')))
    await settle()
    await site.last('1.jpg').gives(jpeg(10, 10, 100))
    const second = pictures.response(at('1.jpg'))
    written()
    const page = watch(await second)
    await settle()
    expect(page.seen).toMatchObject({ size: 100, done: true })
    expect(site.asked).toHaveLength(1)
  })

  it('is not kept when it was only downloaded', async () => {
    const pictures = make()
    const file = pictures.bytes(at('1.jpg'), RANK.download)
    await settle()
    await site.last('1.jpg').gives(jpeg(10, 10, 100))
    await file
    expect(kept.size).toBe(0)
  })

  it('is given from the disk when its host is not known, and never asked for', async () => {
    const pictures = make()
    expect(await pictures.response(at('1.jpg'), { mayAsk: false })).toBeNull()
    kept.set(at('1.jpg'), { bytes: jpeg(10, 10, 100), contentType: 'image/jpeg' })
    expect((await pictures.response(at('1.jpg'), { mayAsk: false }))?.status).toBe(200)
    expect(site.asked).toHaveLength(0)
  })
})

describe('the line', () => {
  it('gives the page on screen the line for itself, then the next pages two at a time, then covers, then downloads', async () => {
    const pictures = make()
    void pictures.bytes(at('download.jpg'), RANK.download).catch(() => {})
    watch(await pictures.response(at('cover.jpg')))
    pictures.want([at('1.jpg'), at('2.jpg')], ['3', '4', '5', '6'].map((n) => at(`${n}.jpg`)))
    await settle()
    // The download and the cover had nobody before them when they came; from now on the pages have.
    const early = site.paths.filter((path) => !/^\d/.test(path)).length
    expect(site.paths.slice(early)).toEqual(['1.jpg', '2.jpg'])
    for (const path of site.paths.slice(0, early)) await site.last(path).gives(jpeg(10, 10, 100))
    for (const page of ['1.jpg', '2.jpg']) await site.last(page).gives(jpeg(10, 10, 100))
    expect(site.paths.slice(early + 2)).toEqual(['3.jpg', '4.jpg'])
    await site.last('4.jpg').gives(jpeg(10, 10, 100))
    expect(site.paths.slice(early + 4)).toEqual(['5.jpg'])
  })

  it('takes eight covers together, in the order they were asked for', async () => {
    // The disk is asked first whether it has them, and answers in any order.
    const slow = (name: string): number => (name.endsWith('c1.jpg') ? 50 : 0)
    const pictures = make({ store: { read: (name) => new Promise((resolve) => setTimeout(() => resolve(null), slow(name))), head: async () => null, write: async () => {} } })
    const answers = Promise.all(Array.from({ length: 10 }, async (_, n) => watch(await pictures.response(at(`c${n + 1}.jpg`)))))
    await pass(10)
    expect(site.asked).toHaveLength(8)
    await pass(50)
    await answers
    // The first one is late, and still goes before the ninth.
    await site.last('c2.jpg').gives(jpeg(10, 10, 100))
    expect(site.paths[8]).toBe('c1.jpg')
  })

  it('leaves the line to the page on screen for as long as it arrives, however slow that is', async () => {
    const pictures = make()
    pictures.want([at('1.jpg')], [at('2.jpg'), at('3.jpg')])
    await settle()
    const slow = site.last('1.jpg').answer()
    await settle()
    for (let second = 0; second < 15; second++) { slow.send(second ? new Uint8Array(1000).fill(1) : jpeg(800, 1200, 5000).subarray(0, 1000)); await pass(1000) }
    expect(site.paths).toEqual(['1.jpg'])
  })

  it('does not let one silent picture hold up the rest: the next ones go, one at a time', async () => {
    const pictures = make()
    pictures.want([at('1.jpg')], [at('2.jpg'), at('3.jpg')])
    await pass(1000)
    expect(site.paths).toEqual(['1.jpg'])
    await pass(1000)
    expect(site.paths).toEqual(['1.jpg', '2.jpg'])
    await site.last('2.jpg').gives(jpeg(10, 10, 100))
    expect(site.paths).toEqual(['1.jpg', '2.jpg', '3.jpg'])
  })

  it('brings a page that is jumped to before all others and lets the ones that were left go', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    pictures.want([at('1.jpg')], [at('2.jpg'), at('3.jpg')])
    await settle()
    await site.last('1.jpg').gives(jpeg(10, 10, 100))
    expect(page.seen.done).toBe(true)
    expect(site.paths).toEqual(['1.jpg', '2.jpg', '3.jpg'])
    pictures.want([at('40.jpg')], [at('41.jpg')])
    await settle()
    expect(site.last('2.jpg').stopped && site.last('3.jpg').stopped).toBe(true)
    expect(site.paths.slice(3)).toEqual(['40.jpg'])
  })

  it('stops a picture when its window leaves, unless it is nearly here', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer({ 'content-length': '900000' })
    await settle()
    site.last('1.jpg').send(jpeg(800, 1200, 900_000).subarray(0, 100_000))
    await settle()
    await page.leave()
    await settle()
    expect(site.last('1.jpg').stopped).toBe(true)
    const nearly = watch(await pictures.response(at('2.jpg')))
    await settle()
    const whole = jpeg(800, 1200, 900_000)
    site.last('2.jpg').answer({ 'content-length': '900000' })
    await settle()
    site.last('2.jpg').send(whole.subarray(0, 800_000))
    await settle()
    await nearly.leave()
    await settle()
    expect(site.last('2.jpg').stopped).toBe(false)
    site.last('2.jpg').send(whole.subarray(800_000)).end()
    await settle()
    expect(kept.get(at('2.jpg'))?.bytes).toHaveLength(900_000)
  })
})

describe('a site that does not answer', () => {
  it('is asked a second time after three seconds, and the first answer is taken', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await pass(2900)
    expect(site.asked).toHaveLength(1)
    await pass(500)
    expect(site.asked).toHaveLength(2)
    await site.asked[1].gives(jpeg(800, 1200, 3000))
    expect(site.asked[0].stopped).toBe(true)
    expect(page.seen.done).toBe(true)
    expect(page.seen.size).toBe(3000)
  })

  it('comes to an honest end after twenty seconds of silence on screen, and unseen when nothing came for a minute', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    const cover = watch(await pictures.response(at('cover.jpg')))
    pictures.want([at('1.jpg')], [])
    await pass(19_000)
    expect(page.seen.failed).toBe(false)
    await pass(2500)
    expect(page.seen.failed).toBe(true)
    expect(site.paths.filter((path) => path === '1.jpg')).toHaveLength(3)
    // Asked again by hand it starts anew.
    const again = watch(await pictures.response(at('1.jpg')))
    await settle()
    await site.last('1.jpg').gives(jpeg(800, 1200, 3000))
    expect(again.seen.done).toBe(true)
    await pass(59_000)
    expect(cover.seen.failed).toBe(false)
    await pass(2000)
    expect(cover.seen.failed).toBe(true)
  })

  it('is asked again as soon when it falls silent half way, and never more than four times for nothing', async () => {
    const pictures = make()
    const cover = watch(await pictures.response(at('1.jpg')))
    await pass(3500)
    const second = site.asked[1].answer({ 'content-length': '3000', etag: '"abc"' })
    await settle()
    second.send(jpeg(800, 1200, 3000).subarray(0, 1000))
    await pass(3500)
    expect(site.asked).toHaveLength(3)
    expect(site.asked[2].headers.Range).toBe('bytes=1000-')
    await pass(50_000)
    expect(site.asked).toHaveLength(2 + 4)
    expect(cover.seen.failed).toBe(false)
    site.asked[1].send(jpeg(800, 1200, 3000).subarray(1000)).end()
    await settle()
    expect(cover.seen).toMatchObject({ size: 3000, done: true })
  })

  it('is asked once more in place of the second request, and the first one keeps its turn at the site', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    pictures.want([at('1.jpg')], [])
    await pass(11_000)
    expect(site.asked.map(({ stopped }) => stopped)).toEqual([false, true, false])
    // A site that needs eleven seconds for a picture has answered the first one by now.
    await site.asked[0].gives(jpeg(800, 1200, 3000))
    expect(page.seen.done).toBe(true)
    expect(site.asked[2].stopped).toBe(true)
  })

  it('is asked at once for a page that comes on screen after it was waited for unseen, and has its time from there', async () => {
    const pictures = make()
    pictures.want([], [at('2.jpg')])
    await pass(30_000)
    const page = watch(await pictures.response(at('2.jpg')))
    const before = site.asked.length
    pictures.want([at('2.jpg')], [])
    await pass(500)
    expect(page.seen.failed).toBe(false)
    expect(site.asked).toHaveLength(before + 1)
    await site.asked[before].gives(jpeg(800, 1200, 3000))
    expect(page.seen.done).toBe(true)
  })

  it('is not asked again and again without a network, and the pages after it are tried again at the next turn', async () => {
    let online = false
    const pictures = make({ online: () => online })
    const page = watch(await pictures.response(at('1.jpg')))
    pictures.want([at('1.jpg')], [at('2.jpg')])
    await settle()
    site.last('1.jpg').fails('net::ERR_INTERNET_DISCONNECTED')
    await settle()
    expect(page.seen.failed).toBe(true)
    site.last('2.jpg').fails('net::ERR_INTERNET_DISCONNECTED')
    await pass(5000)
    expect(site.paths).toEqual(['1.jpg', '2.jpg'])
    online = true
    pictures.want([], [at('2.jpg'), at('3.jpg')])
    await settle()
    expect(site.paths).toEqual(['1.jpg', '2.jpg', '2.jpg', '3.jpg'])
  })

  it('starts from the beginning when the site knows no rest of it', async () => {
    const pictures = make()
    const picture = jpeg(800, 1200, 30_000)
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    // All of it arrives, without a word about its length, and then the line breaks instead of ending.
    site.last('1.jpg').answer({ etag: '"abc"' })
    await settle()
    site.last('1.jpg').send(picture).breaks()
    await pass(1600)
    expect(site.asked[1].headers.Range).toBe('bytes=30000-')
    site.asked[1].answer({}, 416)
    await pass(3100)
    expect(site.asked[2].headers).toEqual({})
    await site.asked[2].gives(picture)
    expect(page.seen).toMatchObject({ size: 30_000, done: true, failed: false })
  })

  it('may take its time as long as something arrives', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    const picture = jpeg(800, 1200, 60_000)
    const slow = site.last('1.jpg').answer({ 'content-length': '60000' })
    await settle()
    for (let sent = 0; sent < 60_000; sent += 1000) { slow.send(picture.subarray(sent, sent + 1000)); await pass(1000) }
    slow.end()
    await settle()
    expect(page.seen.done).toBe(true)
    expect(site.asked).toHaveLength(1)
  })

  it('answers with an error and is asked again after a pause, but never for what is gone', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    const gone = watch(await pictures.response(at('2.jpg')))
    await settle()
    site.last('1.jpg').answer({}, 502)
    site.last('2.jpg').answer({}, 404)
    await settle()
    expect(gone.seen.failed).toBe(true)
    await pass(1000)
    expect(site.asked).toHaveLength(2)
    await pass(1000)
    expect(site.asked).toHaveLength(3)
    await site.last('1.jpg').gives(jpeg(800, 1200, 3000))
    expect(page.seen.done).toBe(true)
  })

  it('is left alone for as long as it asks, and then asked for one picture at a time', async () => {
    const pictures = make()
    for (const n of [1, 2, 3]) watch(await pictures.response(at(`${n}.jpg`)))
    await settle()
    for (const n of [1, 2, 3]) site.last(`${n}.jpg`).answer({ 'retry-after': '5' }, 429)
    await settle()
    await pass(4500)
    expect(site.asked).toHaveLength(3)
    await pass(1000)
    expect(site.asked).toHaveLength(4)
    await site.asked[3].gives(jpeg(10, 10, 100))
    expect(site.asked).toHaveLength(5)
  })
})

describe('a site that is up, but has more to do than it can', () => {
  /** Works through its requests: `workers` at a time with so many `seconds` for each, or all together with so much strength in a `second`. Some are `lost`: they get no answer. */
  function busy({ workers = Infinity, seconds = 0.3, second = 0, lost = () => false }: { workers?: number; seconds?: number; second?: number; lost?(nth: number): boolean }) {
    const log = { asked: 0, open: 0, most: 0 }
    const queue: (() => void)[] = []
    const together = new Set<{ left: number; answer(): void }>()
    let working = 0
    const next = (): void => { while (working < workers && queue.length) queue.shift()!() }
    if (second) setInterval(() => {
      const share = second / 10 / Math.max(1, together.size)
      for (const one of [...together]) if ((one.left -= share) <= 0) { together.delete(one); one.answer() }
    }, 100)
    const open: WebPicturesOptions['open'] = (_url, { signal }) => new Promise((resolve, reject) => {
      log.most = Math.max(log.most, ++log.open)
      let over = false
      const end = (): boolean => { if (over) return false; over = true; log.open--; return true }
      const answer = (): void => { if (end()) resolve(new Response(jpeg(480, 700, 3000) as Uint8Array<ArrayBuffer>)) }
      const one = { left: 1, answer }
      signal.addEventListener('abort', () => { together.delete(one); if (end()) reject(new DOMException('stopped', 'AbortError')) })
      if (lost(log.asked++)) return
      if (second) { together.add(one); return }
      queue.push(() => {
        if (over) return
        working++
        setTimeout(() => { answer(); working--; next() }, seconds * 1000)
      })
      next()
    })
    return { log, open }
  }
  /** Forty covers wanted at once: how many come, and until when. */
  async function covers(open: WebPicturesOptions['open']): Promise<{ came: number; seconds: number }> {
    const pictures = make({ open })
    const seen = { came: 0, seconds: 0 }
    const from = performance.now()
    for (let n = 0; n < 40; n++) void pictures.bytes(at(`c${n}.jpg`), RANK.cover).then(() => { seen.came++; seen.seconds = (performance.now() - from) / 1000 }, () => {})
    await pass(400_000)
    return seen
  }

  it.each([
    ['works on four at a time, three seconds each', { workers: 4, seconds: 3 }, 31],
    ['works on two at a time, five seconds each', { workers: 2, seconds: 5 }, 101],
    ['works on all at once, and is the slower the more there are', { second: 1 }, 45],
    ['does the same with little strength', { second: 0.4 }, 125],
    ['needs eleven seconds for any picture', { seconds: 11 }, 50]
  ])('%s: every cover comes, and it is never asked for more than thirteen at once', async (_name, how, longest) => {
    const { log, open } = busy(how)
    const { came, seconds } = await covers(open)
    expect(came).toBe(40)
    expect(seconds).toBeLessThan(longest)
    expect(log.most).toBeLessThanOrEqual(13)
    expect(log.asked).toBeLessThan(70)
  })

  it('loses requests: a line full of them is not held up', async () => {
    // Two of three get no answer at first, more than the line has places for.
    const { log, open } = busy({ lost: (nth) => nth < 30 && nth % 3 > 0 })
    const { came, seconds } = await covers(open)
    expect(came).toBe(40)
    expect(seconds).toBeLessThan(20)
    expect(log.most).toBeLessThanOrEqual(25)
  })
})

describe('a site of the older kind, that is asked by six connections at most', () => {
  /** Lets six requests out; the others wait here, as they do in the browser's own network code. */
  class OldSite extends Site {
    out = 0
    private readonly waiting: (() => void)[] = []
    override open: WebPicturesOptions['open'] = (url, { signal, headers }) => new Promise((resolve, reject) => {
      const go = (): void => {
        if (signal.aborted) return
        this.out++
        const asked = new Asked(url, headers, signal, resolve, reject)
        this.asked.push(asked)
        // One that is taken back gives its connection to the next.
        signal.addEventListener('abort', () => { if (!(asked as Asked & { over?: true }).over) { this.out--; this.next() } })
      }
      signal.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')))
      if (this.out < 6) go()
      else this.waiting.push(go)
    })
    /** One picture has arrived, and its connection takes the next request. */
    async finish(asked: Asked, bytes: Uint8Array): Promise<void> {
      Object.assign(asked, { over: true })
      asked.send(bytes).end()
      this.out--
      await settle()
      this.next()
      await settle()
    }
    private next(): void { while (this.out < 6 && this.waiting.length) this.waiting.shift()!() }
  }

  it('gets its connections back from pictures that hang, and only those are lost', async () => {
    const old = new OldSite()
    site = old
    const pictures = make()
    const came: number[] = []
    const failed: number[] = []
    const hang = [1, 2, 9, 12, 17, 30]
    for (let n = 0; n < 40; n++) void pictures.bytes(at(`${n}.jpg`), RANK.cover).then(() => { came.push(n) }, () => { failed.push(n) })
    // Everything else is answered at once.
    for (let turn = 0; turn < 1000 && came.length + failed.length < 40; turn++) {
      await pass(100)
      for (const asked of old.asked) if (!asked.stopped && !(asked as Asked & { over?: true }).over && !hang.includes(Number(/(\d+)\.jpg/.exec(asked.url)![1]))) {
        Object.assign(asked, { over: true })
        asked.answer({ 'content-length': '200' })
        await settle()
        await old.finish(asked, jpeg(10, 10, 200))
      }
    }
    expect(failed.sort((a, b) => a - b)).toEqual(hang)
    expect(came).toHaveLength(34)
  })

  it('is not taken for silent while its line is full, and no cover is given up or asked for twice', async () => {
    const old = new OldSite()
    site = old
    const pictures = make()
    const covers = await Promise.all(Array.from({ length: 14 }, async (_, n) => watch(await pictures.response(at(`c${n + 1}.jpg`)))))
    await settle()
    const bytes = jpeg(800, 1200, 60_000)
    let done = 0
    // Every cover takes nine seconds: longer than anyone would wait for a silent site, but something arrives all the time.
    for (let second = 0; done < 14 && second < 60; second++) {
      for (const asked of old.asked.slice(done)) {
        const at = (asked as Asked & { at?: number }).at ?? 0
        if (at === 0) { asked.answer({ 'content-length': '60000' }); await settle() }
        Object.assign(asked, { at: at + 1 })
        if (at + 1 < 9) asked.send(bytes.subarray(at * 5000, (at + 1) * 5000))
        else { await old.finish(asked, bytes.subarray(at * 5000)); done++ }
      }
      await pass(1000)
    }
    expect(covers.filter(({ seen }) => seen.failed)).toHaveLength(0)
    expect(covers.filter(({ seen }) => seen.done)).toHaveLength(14)
    expect(old.asked).toHaveLength(14)
  })
})

describe('a picture that stops half way', () => {
  const picture = jpeg(800, 1200, 50_000)

  it('goes on from there, and the window notices nothing', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer({ 'content-length': '50000', etag: '"abc"' })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 20_000))
    await settle()
    site.last('1.jpg').breaks()
    await pass(2000)
    expect(site.asked).toHaveLength(2)
    expect(site.asked[1].headers).toEqual({ Range: 'bytes=20000-', 'If-Range': '"abc"' })
    site.asked[1].answer({ 'content-range': 'bytes 20000-49999/50000', 'content-length': '30000', etag: '"abc"' }, 206)
    await settle()
    site.asked[1].send(picture.subarray(20_000)).end()
    await settle()
    expect(page.seen.failed).toBe(false)
    expect(Uint8Array.from(page.seen.bytes)).toEqual(picture)
    expect(kept.get(at('1.jpg'))?.bytes).toEqual(picture)
  })

  it('is read again from the start on a site that cannot go on, and skipped as far as it is here', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer({ 'content-length': '50000' })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 20_000)).end()
    await pass(2000)
    expect(site.asked).toHaveLength(2)
    await site.asked[1].gives(picture)
    expect(Uint8Array.from(page.seen.bytes)).toEqual(picture)
  })

  it('is given up when another picture comes in its place', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer({ 'content-length': '50000' })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 20_000)).end()
    await pass(2000)
    await site.asked[1].gives(jpeg(801, 1200, 50_000))
    expect(page.seen.failed).toBe(true)
    expect(kept.size).toBe(0)
  })
})

describe('a picture that stops half way at a site whose mark for a file is no proper one', () => {
  // Lotus's store: an ETag without quotes, which nobody may send back in an If-Range.
  const picture = jpeg(800, 1200, 50_000)
  const mark = { etag: 'unverified:5db9_d20261001', 'accept-ranges': 'bytes' }
  /** It breaks off after 20,000 bytes and is asked for again. */
  const broken = async (headers: Record<string, string>) => {
    const page = watch(await make().response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer({ 'content-length': '50000', ...headers })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 20_000))
    await settle()
    site.last('1.jpg').breaks()
    await pass(2000)
    expect(site.asked).toHaveLength(2)
    return page
  }
  it('goes on from there when the rest is of the same file', async () => {
    const page = await broken(mark)
    expect(site.asked[1].headers).toEqual({ Range: 'bytes=20000-' })
    site.asked[1].answer({ 'content-range': 'bytes 20000-49999/50000', 'content-length': '30000', ...mark }, 206)
    await settle()
    site.asked[1].send(picture.subarray(20_000)).end()
    await settle()
    expect(Uint8Array.from(page.seen.bytes)).toEqual(picture)
  })
  it.each([
    ['of another file', { 'content-range': 'bytes 20000-49999/50000', etag: 'unverified:other' }],
    ['of a file of another length', { ...mark, 'content-range': 'bytes 20000-59999/60000' }],
    ['of a file nobody knows', { 'content-range': 'bytes 20000-49999/50000' }]
  ])('begins again when the rest is %s', async (_name, headers) => {
    const page = await broken(mark)
    site.asked[1].answer({ 'content-length': '30000', ...headers }, 206)
    await pass(4000)
    expect(site.asked[1].stopped).toBe(true)
    expect(site.asked[2].headers).toEqual({})
    await site.asked[2].gives(picture, mark)
    expect(Uint8Array.from(page.seen.bytes)).toEqual(picture)
  })
  it('is read from the start when the site never said that it can send parts', async () => {
    await broken({ etag: mark.etag })
    expect(site.asked[1].headers).toEqual({})
  })
})

describe('a page of a chapter that is translated ahead', () => {
  const ask = async (ahead: () => Promise<void>, options: { ahead?: boolean; mayAsk?: boolean }) => {
    const said: string[] = []
    const pictures = { ahead: (url: string) => { said.push(`ahead ${url}`); return ahead() }, response: async (url: string) => { said.push(`shown ${url}`); return new Response('') } }
    const error = await SourceService.prototype.webImageResponse.call({ pictures } as unknown as SourceService, '1.jpg', options).then(() => null, (cause: unknown) => cause)
    return { said, error }
  }
  it('is brought to the disk after everything else, and handed over from there', async () => {
    expect((await ask(async () => {}, { ahead: true })).said).toEqual(['ahead 1.jpg', 'shown 1.jpg'])
    expect((await ask(async () => {}, {})).said).toEqual(['shown 1.jpg'])
    expect((await ask(async () => {}, { ahead: true, mayAsk: false })).said).toEqual(['shown 1.jpg'])
  })
  it('is not asked for in another way when its site asks to wait, also in words of its own', async () => {
    for (const cause of [new LookupError('rate-limited'), new NoPicture()]) expect(await ask(async () => { throw cause }, { ahead: true })).toMatchObject({ said: ['ahead 1.jpg'], error: { code: 'rate-limited' } })
    expect(await ask(async () => { throw new LookupError('not-found') }, { ahead: true })).toMatchObject({ error: { code: 'not-found' } })
  })
})

describe('a picture that is kept ahead of its reader', () => {
  const picture = jpeg(800, 1200, 400_000)
  const never = new AbortController().signal
  /** Asks for one, and says whether it came. */
  const ahead = (pictures: WebPictures, path: string, signal = never) => {
    const seen = { done: false, error: null as unknown }
    void pictures.ahead(at(path), signal).then(() => { seen.done = true }, (error: unknown) => { seen.error = error })
    return seen
  }
  /** On its way, with 100,000 bytes here. */
  const arriving = async (path: string, headers: Record<string, string> = { etag: '"abc"' }): Promise<void> => {
    await settle()
    site.last(path).answer({ 'content-length': '400000', ...headers })
    await settle()
    site.last(path).send(picture.subarray(0, 100_000))
    await settle()
  }
  const rest = async (path: string): Promise<void> => {
    site.last(path).answer({ 'content-range': 'bytes 100000-399999/400000', 'content-length': '300000', etag: '"abc"' }, 206)
    await settle()
    site.last(path).send(picture.subarray(100_000)).end()
    await settle()
  }

  it('is done once it is on the disk, and asks nobody when it is there', async () => {
    let written = (): void => {}
    const pictures = make({ store: { read: async (name) => kept.get(name) ?? null, head: async (name) => kept.get(name)?.bytes ?? null, write: (name, bytes) => new Promise((resolve) => { written = () => { kept.set(name, { bytes, contentType: 'image/jpeg' }); resolve() } }) } })
    const seen = ahead(pictures, '1.jpg')
    await settle()
    await site.last('1.jpg').gives(picture)
    expect(seen.done).toBe(false)
    written()
    await settle()
    expect(seen.done).toBe(true)
    const again = ahead(pictures, '1.jpg')
    await settle()
    expect(again.done).toBe(true)
    expect(site.asked).toHaveLength(1)
  })

  it('waits for everything else, on every site', async () => {
    const pictures = make()
    watch(await pictures.response('https://b.test/cover.jpg'))
    const file = pictures.bytes('https://c.test/file.jpg', RANK.download)
    ahead(pictures, '1.jpg')
    await pass(2000)
    expect(site.asked).toHaveLength(2)
    await site.last('cover.jpg').gives(jpeg(10, 10, 100))
    expect(site.asked).toHaveLength(2)
    await site.last('file.jpg').gives(jpeg(10, 10, 100))
    await file
    await pass(1000)
    expect(site.paths[2]).toBe('1.jpg')
  })

  it('steps back at once for a page on screen, also at another site, and goes on from where it was', async () => {
    const pictures = make()
    const seen = ahead(pictures, '1.jpg')
    await arriving('1.jpg')
    pictures.want(['https://b.test/page.jpg'], [])
    await settle()
    expect(site.asked.map(({ stopped }) => stopped)).toEqual([true, false])
    await pass(5000)
    expect(site.asked.filter(({ url }) => url === at('1.jpg'))).toHaveLength(1)
    await site.last('page.jpg').gives(jpeg(10, 10, 100))
    await pass(1000)
    expect(site.last('1.jpg').headers).toEqual({ Range: 'bytes=100000-', 'If-Range': '"abc"' })
    await rest('1.jpg')
    expect(seen).toEqual({ done: true, error: null })
    expect(kept.get(at('1.jpg'))?.bytes).toEqual(picture)
  })

  it('is let in when nearly all of it is here', async () => {
    const pictures = make()
    const seen = ahead(pictures, '1.jpg')
    await settle()
    site.last('1.jpg').answer({ 'content-length': '400000' })
    await settle()
    site.last('1.jpg').send(picture.subarray(0, 300_000))
    await settle()
    pictures.want([at('2.jpg')], [])
    await settle()
    expect(site.last('1.jpg').stopped).toBe(false)
    site.last('1.jpg').send(picture.subarray(300_000)).end()
    await settle()
    expect(seen.done).toBe(true)
  })

  it('steps back for a page of a site that somebody waits for, and goes on once it is there', async () => {
    let waiting = false
    const pictures = make({ busy: () => waiting })
    const seen = ahead(pictures, '1.jpg')
    await arriving('1.jpg')
    waiting = true
    pictures.makeWay()
    expect(site.last('1.jpg').stopped).toBe(true)
    await pass(3000)
    expect(site.asked).toHaveLength(1)
    waiting = false
    await pass(500)
    expect(site.asked).toHaveLength(2)
    await rest('1.jpg')
    expect(seen.done).toBe(true)
  })

  it('does not begin in the moment between two chapters of a download', async () => {
    let waiting = false
    const pictures = make({ busy: () => waiting })
    const file = pictures.bytes(at('file.jpg'), RANK.download)
    ahead(pictures, '1.jpg')
    await settle()
    await site.last('file.jpg').gives(jpeg(10, 10, 100))
    await file
    // The page of the next chapter is asked for a few milliseconds later.
    await pass(20)
    waiting = true
    pictures.makeWay()
    await pass(1000)
    expect(site.paths).toEqual(['file.jpg'])
    waiting = false
    await pass(1000)
    expect(site.paths).toEqual(['file.jpg', '1.jpg'])
  })

  it('has its full time again after it stood back for long', async () => {
    // The clock of the test begins at nought, which would count as "not begun".
    await pass(1000)
    const pictures = make()
    const seen = ahead(pictures, '1.jpg')
    /** A thousand bytes every two seconds. */
    const trickle = async (path: string, from: number, minutes: number): Promise<number> => {
      const asked = site.last(path)
      let sent = from
      for (let turn = 0; turn < minutes * 30; turn++) { asked.send(picture.subarray(sent, sent += 1000)); await pass(2000) }
      return sent
    }
    // Four minutes of its own, then three for a download: together more than one picture may take.
    await settle()
    site.last('1.jpg').answer({ 'content-length': '400000', etag: '"abc"' })
    await settle()
    const here = await trickle('1.jpg', 0, 4)
    const file = pictures.bytes(at('file.jpg'), RANK.download)
    await settle()
    expect(site.last('1.jpg').stopped).toBe(true)
    site.last('file.jpg').answer({ 'content-length': '400000' })
    await settle()
    site.last('file.jpg').send(picture.subarray(await trickle('file.jpg', 0, 3))).end()
    await file
    await pass(1000)
    expect(site.last('1.jpg').headers.Range).toBe(`bytes=${here}-`)
    expect(site.last('1.jpg').stopped).toBe(false)
    site.last('1.jpg').answer({ 'content-range': `bytes ${here}-399999/400000`, etag: '"abc"' }, 206)
    await settle()
    site.last('1.jpg').send(picture.subarray(here)).end()
    await settle()
    expect(seen).toEqual({ done: true, error: null })
  })

  it('goes on as an ordinary page when its reader comes to it', async () => {
    const pictures = make()
    ahead(pictures, '1.jpg')
    await arriving('1.jpg')
    pictures.want([at('1.jpg')], [at('2.jpg')])
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    expect(site.asked.map(({ stopped }) => stopped)).toEqual([false])
    expect(page.seen.size).toBe(100_000)
  })

  it('is one of the last again when its reader went somewhere else', async () => {
    const pictures = make()
    ahead(pictures, '1.jpg')
    await arriving('1.jpg')
    // Seen in the list, or in a window, and left.
    pictures.want([at('1.jpg')], [])
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    pictures.want([at('9.jpg')], [])
    await page.leave()
    await settle()
    await pass(500)
    expect(site.asked.map(({ url, stopped }) => [url.slice(-5), stopped])).toEqual([['1.jpg', true], ['9.jpg', false]])
    await site.last('9.jpg').gives(jpeg(10, 10, 100))
    await pass(1000)
    expect(site.last('1.jpg').headers.Range).toBe('bytes=100000-')
  })

  it.each([429, 503, 500])('is not asked for again and again when its site answers %s', async (status) => {
    const pictures = make()
    const seen = ahead(pictures, '1.jpg')
    await settle()
    site.last('1.jpg').answer({}, status)
    await pass(30_000)
    expect(site.asked).toHaveLength(1)
    expect(seen.error).toBeInstanceOf(LookupError)
  })

  it('goes on by itself when the line breaks for a moment', async () => {
    const pictures = make()
    const seen = ahead(pictures, '1.jpg')
    await arriving('1.jpg')
    site.last('1.jpg').breaks()
    await pass(2000)
    expect(site.last('1.jpg').headers.Range).toBe('bytes=100000-')
    await rest('1.jpg')
    expect(seen).toEqual({ done: true, error: null })
  })

  it('is let go of when it is not wanted any more', async () => {
    const pictures = make()
    const control = new AbortController()
    const seen = ahead(pictures, '1.jpg', control.signal)
    await arriving('1.jpg')
    control.abort()
    await settle()
    expect(site.last('1.jpg').stopped).toBe(true)
    expect(seen.error).toMatchObject({ code: 'cancelled' })
    // And when it had not even begun.
    const late = ahead(pictures, '2.jpg', control.signal)
    await settle()
    expect(late.error).toMatchObject({ code: 'cancelled' })
    expect(site.asked).toHaveLength(1)
  })

  it('stays for whoever else wants it when it is let go of', async () => {
    const pictures = make()
    const control = new AbortController()
    ahead(pictures, '1.jpg', control.signal)
    await arriving('1.jpg')
    const whole = pictures.bytes(at('1.jpg'))
    await settle()
    control.abort()
    await settle()
    expect(site.last('1.jpg').stopped).toBe(false)
    site.last('1.jpg').send(picture.subarray(100_000)).end()
    expect((await whole).bytes).toEqual(picture)
  })

  it('does not press a silent site: it is asked a second time after ten seconds, not after three', async () => {
    const pictures = make()
    ahead(pictures, '1.jpg')
    await pass(9500)
    expect(site.asked).toHaveLength(1)
    await pass(1000)
    expect(site.asked).toHaveLength(2)
  })

  it('says what went wrong', async () => {
    const pictures = make()
    const gone = ahead(pictures, 'gone.jpg')
    await settle()
    site.last('gone.jpg').answer({}, 404)
    await settle()
    expect(gone.error).toMatchObject({ code: 'not-found' })
  })
})

describe('what is no picture, or too large', () => {
  it('is refused at once and never kept', async () => {
    const pictures = make()
    const page = watch(await pictures.response(at('1.jpg')))
    await settle()
    await site.last('1.jpg').gives(new TextEncoder().encode('<!doctype html><title>Too many requests</title>'), { 'content-type': 'image/jpeg' })
    expect(page.seen.failed).toBe(true)
    expect(page.seen.size).toBe(0)
    expect(kept.size).toBe(0)
    expect(site.asked).toHaveLength(1)
  })

  it('is stopped by its stated length, by what arrives, or by its dots', async () => {
    const pictures = make()
    const all = await Promise.all(['length.jpg', 'arrives.jpg', 'dots.jpg'].map(async (path) => watch(await pictures.response(at(path)))))
    await settle()
    site.last('length.jpg').answer({ 'content-length': String(90 * 1024 * 1024) })
    site.last('arrives.jpg').answer()
    site.last('dots.jpg').answer()
    await settle()
    site.last('dots.jpg').send(jpeg(30_000, 30_000, 5000))
    site.last('arrives.jpg').send(jpeg(800, 1200, 1000).subarray(0, 900))
    for (let n = 0; n < 31 && !site.last('arrives.jpg').stopped; n++) { site.last('arrives.jpg').send(new Uint8Array(1024 * 1024).fill(1)); await settle() }
    await settle()
    expect(all.map((page) => page.seen.failed)).toEqual([true, true, true])
    expect(site.asked.every((request) => request.stopped)).toBe(true)
  })
})

describe('sizes', () => {
  it('of the reader’s pictures are told from their first bytes, and known for the ones that are here', async () => {
    const pictures = make()
    kept.set(at('3.jpg'), { bytes: jpeg(700, 9000, 400), contentType: 'image/jpeg' })
    pictures.want([at('1.jpg')], [at('3.jpg')])
    await settle()
    // What is on disk is not asked for again.
    expect(site.paths).toEqual(['1.jpg'])
    site.last('1.jpg').answer()
    await settle()
    site.last('1.jpg').send(jpeg(800, 1200, 90_000).subarray(0, 2000))
    await settle()
    expect(sizes).toEqual(['1.jpg 800x1200'])
    expect(await pictures.sizes(['1', '2', '3'].map((n) => at(`${n}.jpg`)))).toEqual([{ width: 800, height: 1200 }, null, { width: 700, height: 9000 }])
  })
})

describe('covers', () => {
  const small = jpeg(480, 700, 300)

  it('that are much too wide come as a smaller copy, which is made once', async () => {
    const shrink = vi.fn(() => small)
    const pictures = make({ shrink })
    const card = watch(await pictures.response(at('huge.jpg'), { width: 480 }))
    await settle()
    site.last('huge.jpg').answer()
    await settle()
    site.last('huge.jpg').send(jpeg(6400, 9188, 9000).subarray(0, 4000))
    await settle()
    expect(card.seen.size).toBe(0)
    site.last('huge.jpg').send(jpeg(6400, 9188, 9000).subarray(4000)).end()
    await settle()
    expect(Uint8Array.from(card.seen.bytes)).toEqual(small)
    const again = watch(await pictures.response(at('huge.jpg'), { width: 480 }))
    await settle()
    expect(again.seen.size).toBe(300)
    expect(shrink).toHaveBeenCalledTimes(1)
    expect(site.asked).toHaveLength(1)
  })

  it('of a kind only the window can open are shown small once it has made the copy', async () => {
    const pictures = make({ shrink: () => null })
    await pictures.keepSmaller(at('1.webp'), 480, small)
    expect(kept.size).toBe(0)
    kept.set(at('1.webp'), { bytes: jpeg(3000, 4000, 900), contentType: 'image/jpeg' })
    await pictures.keepSmaller(at('1.webp'), 480, jpeg(2000, 3000, 900))
    expect(kept.size).toBe(1)
    await pictures.keepSmaller(at('1.webp'), 480, small)
    const card = watch(await pictures.response(at('1.webp'), { width: 480 }))
    await settle()
    expect(card.seen.size).toBe(300)
  })

  it('for strips are given from the copy the window has just made, also while the picture itself is still being written', async () => {
    const strip = jpeg(240, 350, 120), slow: (() => void)[] = []
    const pictures = make({ store: {
      read: async (name) => kept.get(name) ?? null,
      head: async (name, length) => kept.get(name)?.bytes.subarray(0, length) ?? null,
      write: async (name, bytes) => { if (!name.endsWith(' 240')) await new Promise<void>((done) => { slow.push(done) }); kept.set(name, { bytes, contentType: 'image/jpeg' }) }
    } })
    const first = watch(await pictures.response(at('1.jpg')))
    await settle()
    site.last('1.jpg').answer().send(jpeg(800, 1200, 5000)).end()
    await settle()
    expect(first.seen.size).toBe(5000)
    const made = pictures.keepSmaller(at('1.jpg'), 240, strip)
    const shown = watch(await pictures.response(at('1.jpg'), { width: 240 }))
    await settle()
    expect(shown.seen.size).toBe(120)
    expect(kept.size).toBe(0)
    for (const done of slow) done()
    await made
    const again = watch(await pictures.response(at('1.jpg'), { width: 240 }))
    await settle()
    expect(again.seen.size).toBe(120)
    expect([...kept.keys()]).toEqual([at('1.jpg'), `${at('1.jpg')} 240`])
    expect(site.asked).toHaveLength(1)
  })

  it('for strips are never made here: until the window has one, the copy for a card does as well, or the picture itself', async () => {
    const shrink = vi.fn(() => small)
    const pictures = make({ shrink })
    kept.set(at('1.jpg'), { bytes: jpeg(3000, 4000, 900), contentType: 'image/jpeg' })
    const whole = watch(await pictures.response(at('1.jpg'), { width: 240 }))
    await settle()
    expect(whole.seen.size).toBe(900)
    expect(shrink).not.toHaveBeenCalled()
    kept.set(`${at('1.jpg')} 480`, { bytes: small, contentType: 'image/jpeg' })
    const card = watch(await pictures.response(at('1.jpg'), { width: 240 }))
    await settle()
    expect(card.seen.size).toBe(300)
  })

  it('that have left the disk are still opened from their copy, and no site is asked', async () => {
    const pictures = make()
    kept.set(`${at('1.jpg')} 480`, { bytes: small, contentType: 'image/jpeg' })
    const whole = watch(await pictures.response(at('1.jpg')))
    await settle()
    expect(whole.seen.size).toBe(300)
    expect(site.asked).toHaveLength(0)
  })

  it('that are far too wide are handed over whole, also when there is no smaller copy', async () => {
    const pictures = make()
    const [huge, fine] = await Promise.all(['huge.webp', 'fine.jpg'].map(async (path) => watch(await pictures.response(at(path), { width: 480 }))))
    await settle()
    for (const [path, width] of [['huge.webp', 3000], ['fine.jpg', 900]] as const) site.last(path).answer().send(jpeg(width, 4000, 6000).subarray(0, 4000))
    await settle()
    expect([huge.seen.size, fine.seen.size]).toEqual([0, 4000])
    site.last('huge.webp').send(jpeg(3000, 4000, 6000).subarray(4000)).end()
    await settle()
    expect(huge.seen).toMatchObject({ size: 6000, done: true })
  })

  it('of an ordinary size, or of a kind that cannot be opened here, come as they are', async () => {
    const pictures = make({ shrink: () => null })
    const pages = await Promise.all(['fine.jpg', 'odd.jpg'].map(async (path) => watch(await pictures.response(at(path), { width: 480 }))))
    await settle()
    await site.last('fine.jpg').gives(jpeg(900, 1300, 5000))
    await site.last('odd.jpg').gives(jpeg(3000, 4000, 6000))
    expect(pages.map((page) => page.seen.size)).toEqual([5000, 6000])
  })
})
