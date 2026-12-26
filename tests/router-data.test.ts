import { describe, expect, it } from 'vitest'
import { routerData, valuesOf } from '../src/main/sources/router-data'

const page = (data: string): string => `<html><body><script>window.x={posts:[1]}</script><script data-tsr-stream-part="">$_TSR.router=($R=>$R[0]={${data}})($R["tsr"])</script><script>later({posts:[2]})</script></body></html>`
const read = (data: string, name = 'posts'): unknown => valuesOf(routerData(page(data))!, name)[0]

describe('the data of a page made with TanStack Router', () => {
  it('is read as it stands: names without quotes, true as !0, and objects that are put aside', () => {
    expect(read('state:"a",posts:$R[5]=[$R[6]={id:7,slug:"a-b",isNovel:!1,hot:!0,rating:9.5,less:-.5,far:1e3,none:null,gone:void 0,"odd name":"x",3:"y"},$R[8]={chapters:$R[9]=[]}],after:1'))
      .toEqual([{ id: 7, slug: 'a-b', isNovel: false, hot: true, rating: 9.5, less: -0.5, far: 1000, none: null, gone: undefined, 'odd name': 'x', 3: 'y' }, { chapters: [] }])
  })
  it('reads the signs of a text, and words in it that look like data', () => {
    expect(read(String.raw`posts:"He said \"posts:[1]\" \x3Cp>caf\u00e9\x3C/p>\nand a \\"`)).toBe('He said "posts:[1]" <p>café</p>\nand a \\')
  })
  it('knows an object by its number, also one that points back to itself', () => {
    const [first, second] = read('posts:$R[1]=[$R[2]={name:"A"},$R[2]]') as { name: string }[]
    expect(second).toBe(first)
    const loop = read('posts:$R[1]={name:"A",self:$R[1]}') as { self: unknown }
    expect(loop.self).toBe(loop)
  })
  it('takes a moment as its words', () => {
    expect(read('posts:$R[1]={at:new Date("2026-12-25T19:26:41.228Z")}')).toEqual({ at: '2026-12-25T19:26:41.228Z' })
  })
  it('gives every value of a name, and leaves out what is no plain data', () => {
    const data = routerData(page('posts:$R[1]($R[2]),a:$R[3]={posts:1},b:$R[4]={myposts:5,posts:[2,run()]},c:$R[5]={posts:[3]}'))!
    expect(valuesOf(data, 'posts')).toEqual([1, [3]])
  })
  it('is not there on other pages', () => {
    expect(routerData('<script id="__NEXT_DATA__">{"posts":[]}</script>')).toBeNull()
  })
  it('a page that is cut off, or never ends, is over quickly', () => {
    const start = process.cpuUsage()
    for (const data of ['posts:[', 'posts:{a:', 'posts:"', `posts:${'['.repeat(100_000)}`, 'posts:[1,'.repeat(20_000), `posts:"${'\\"'.repeat(50_000)}`]) expect(valuesOf(routerData(`$_TSR.router=${data}`)!, 'posts')).toEqual([])
    const { user } = process.cpuUsage(start)
    expect(user / 1000).toBeLessThan(1500)
  })
})
